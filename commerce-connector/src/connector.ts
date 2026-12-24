import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { errorCode, NO_ANSWER } from "./api.js";
import type { Cmssy, OpenCommands } from "./cmssy.js";
import type { Command, Erp, Line } from "./erp.js";
import { store } from "./store.js";

export const VERSION = "1.0.0";
const CONTRACT = 1;
const MAX_BODY = 1_000_000;

// `itemId` names the order line. The product is `recordId` and `variantId`.
type SentLine = Line & { recordId?: string; variantId?: string | null };
type SentCommand = Omit<Command, "lines"> & { lines: SentLine[] };
type Report = { orderId: string; poolId: string; key: string };
// `items` remembers which item an order line took. A return needs it when the
// webhook was lost or the mapping is gone.
type Outbox = { reports: Record<string, Report>; items: Record<string, string> };
export type Mapping = { itemId: string; target: { recordId: string; variantId?: string } };

export type ConnectorOptions = {
  cmssy: Omit<Cmssy, "bind" | "resolve" | "importSale" | "cursor" | "changes" | "orders" | "order">;
  erp: Erp;
  outboxPath: string;
  // Which item of your ERP is which product or variant in cmssy.
  mappings: Mapping[];
  port?: number;
  now?: () => number;
  // The acceptance test uses this to lose an answer on purpose.
  beforeReport?: (command: Report) => void;
  log?: (message: string) => void;
};

// Two order lines may ask for the same item. The ERP has to see their sum.
export function totals(lines: Line[]): Line[] {
  const sums = new Map<string, number>();
  for (const { itemId, quantity } of lines) sums.set(itemId, (sums.get(itemId) ?? 0) + quantity);
  return [...sums].map(([itemId, quantity]) => ({ itemId, quantity }));
}

async function rawBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("Body too large");
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function connector(options: ConnectorOptions) {
  const { cmssy, erp, mappings, now = Date.now, log = () => {} } = options;
  const outbox = store<Outbox>(options.outboxPath, { reports: {}, items: {} });
  let busy: Promise<void> = Promise.resolve();

  const report = async (entry: Report) => {
    const result = erp.result(entry.key);
    if (!result) return;
    options.beforeReport?.(entry);
    await cmssy.report({ ...entry, result });
    outbox.write(({ reports }) => delete reports[entry.key]);
  };

  // One pass at a time. Whatever fails stays in the outbox for the next pass.
  const flush = () =>
    (busy = busy.then(async () => {
      for (const entry of Object.values(outbox.read().reports))
        await report(entry).catch((error: unknown) => {
          log(`report ${entry.key}: ${errorCode(error) ?? NO_ANSWER}`);
        });
    }));

  // The ERP saves the effect and the result. Then the result waits here until
  // cmssy has it.
  const carryOut = (command: Command) => {
    const { key, orderId, poolId } = command;
    erp.handle(command);
    outbox.write(({ reports }) => (reports[key] = { orderId, poolId, key }));
  };

  // cmssy lists what it still waits for. What this ERP recorded is reported
  // again. A command it has never seen lost its webhook, so it is carried out
  // now. Its key makes a late webhook harmless. Only a `reserve` is left alone:
  // cmssy ends it at its deadline, and a hold taken now could outlive the order.
  // A return of a line that nobody remembers waits for a person or its webhook.
  const recover = async () => {
    let after: string | null = null;
    do {
      const { items, nextCursor }: { items: OpenCommands[]; nextCursor: string | null } = await cmssy.open(after);
      for (const { orderId, poolId, qualification, commands } of items)
        for (const { status, action, lines, ...open } of commands) {
          if (!["PENDING", "UNKNOWN"].includes(status)) continue;
          const taken = lines.every(({ itemId }) => qualification || itemId in outbox.read().items);
          const lost =
            action === "RELEASE" ||
            (status === "UNKNOWN" && (action === "COMMIT" || (action === "RESTOCK" && taken)));
          if (!lost && !erp.result(open.key)) continue;
          carryOut({
            ...open,
            action: action.toLowerCase() as Command["action"],
            orderId,
            poolId,
            qualification,
            lines: totals(lines.map(erpLine)),
          });
        }
      after = nextCursor;
    } while (after);
    await flush();
  };

  // The number is absolute, so sending it twice changes nothing.
  const syncStock = async () => {
    const { free, revision } = erp.stock();
    for (const { itemId, target } of mappings) {
      const { epoch } = await cmssy.stock(target);
      await cmssy.sync({
        target,
        available: Math.max(0, free[itemId] ?? 0),
        sourceVersion: String(revision),
        asOf: new Date(now()).toISOString(),
        epoch,
      });
    }
  };

  // Once an order line took an item, it keeps it. A test run sends no product:
  // there `itemId` is already the ERP item. A product without a mapping gets a
  // name the ERP does not have, so it is rejected and never sold from the wrong
  // shelf.
  const erpLine = ({ itemId, quantity, recordId, variantId }: SentLine): Line => {
    const taken = outbox.read().items[itemId];
    if (taken || !recordId) return { itemId: taken ?? itemId, quantity };
    const mapping = mappings.find(
      ({ target }) => target.recordId === recordId && (target.variantId ?? null) === (variantId ?? null),
    );
    if (!mapping) return { itemId: `unmapped:${recordId}`, quantity };
    outbox.write(({ items }) => (items[itemId] = mapping.itemId));
    return { itemId: mapping.itemId, quantity };
  };

  const receive = ({ event, data }: { event: string; data: unknown }) => {
    if (event !== "inventory.command") return;
    const { command } = data as { command: SentCommand };
    carryOut({ ...command, lines: totals(command.lines.map(erpLine)) });
  };

  const server = createServer((request, response) => {
    const answer = (status: number) => response.writeHead(status).end();
    rawBody(request)
      .then(async (body) => {
        const signature = request.headers["x-cmssy-signature"];
        const webhook = await cmssy.webhook(body, signature as string | undefined, now());
        if (!webhook) return answer(401);
        receive(webhook);
        // 200 confirms that the command was stored, not its result.
        answer(200);
        void flush();
      })
      .catch((error: unknown) => {
        log(`command refused: ${String(error)}`);
        // cmssy delivers the same command again after any answer but 2xx.
        if (!response.headersSent) answer(500);
      });
  });

  return {
    flush,
    recover,
    syncStock,
    pending: () => Object.keys(outbox.read().reports).length,
    async start() {
      await new Promise<void>((ready, failed) =>
        server.once("error", failed).listen(options.port ?? 0, "127.0.0.1", ready),
      );
      await cmssy.announce({ version: VERSION, contract: CONTRACT });
      await recover();
      return (server.address() as AddressInfo).port;
    },
    async stop() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await busy;
    },
  };
}
