import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiError, NO_ANSWER, type Api } from "./api.js";
import type { Command, Erp, Line } from "./erp.js";
import { ANNOUNCE, OPEN, REPORT, STOCK, SYNC } from "./operations.js";
import { verify } from "./signature.js";
import { store } from "./store.js";

export const VERSION = "1.0.0";
const CONTRACT = 1;
const MAX_BODY = 1_000_000;

// `itemId` names the order line. The product is `recordId` and `variantId`.
type SentLine = Line & { recordId?: string; variantId?: string | null };
type SentCommand = Omit<Command, "lines"> & { lines: SentLine[] };
type Report = { orderId: string; poolId: string; key: string };
type Open = {
  order: {
    openExternalOperations: {
      nextCursor: string | null;
      items: { orderId: string; poolId: string; commands: { key: string; status: string }[] }[];
    };
  };
};
export type Mapping = { itemId: string; target: { recordId: string; variantId?: string } };

export type ConnectorOptions = {
  api: Api;
  erp: Erp;
  secret: string;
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
  const { api, erp, secret, mappings, now = Date.now, log = () => {} } = options;
  const outbox = store<Record<string, Report>>(options.outboxPath, {});
  let busy: Promise<void> = Promise.resolve();

  const report = async (entry: Report) => {
    const result = erp.result(entry.key);
    if (!result) return;
    options.beforeReport?.(entry);
    await api(REPORT, { input: { ...entry, result } });
    outbox.write((pending) => delete pending[entry.key]);
  };

  // One pass at a time. Whatever fails stays in the outbox for the next pass.
  const flush = () =>
    (busy = busy.then(async () => {
      for (const entry of Object.values(outbox.read()))
        await report(entry).catch((error: unknown) => {
          const code = error instanceof ApiError ? error.code : NO_ANSWER;
          log(`report ${entry.key}: ${code}`);
        });
    }));

  // cmssy lists what it still waits for. Answer only what this ERP recorded.
  // A key it has never seen stays unanswered: silence is safer than a guess.
  const recover = async () => {
    let after: string | null = null;
    do {
      const page: Open = await api<Open>(OPEN, { after });
      const { items, nextCursor } = page.order.openExternalOperations;
      for (const { orderId, poolId, commands } of items)
        for (const { key, status } of commands)
          if (["PENDING", "UNKNOWN"].includes(status) && erp.result(key))
            outbox.write((pending) => (pending[key] = { orderId, poolId, key }));
      after = nextCursor;
    } while (after);
    await flush();
  };

  // The number is absolute, so sending it twice changes nothing.
  const syncStock = async () => {
    const { free, revision } = erp.stock();
    for (const { itemId, target } of mappings) {
      const { inventory } = await api<{ inventory: { get: { epoch: number } } }>(STOCK, { target });
      await api(SYNC, {
        target,
        available: Math.max(0, free[itemId] ?? 0),
        sourceVersion: String(revision),
        asOf: new Date(now()).toISOString(),
        epoch: inventory.get.epoch,
      });
    }
  };

  // A test run sends no product: there `itemId` is already the ERP item. A
  // product without a mapping gets a name the ERP does not have, so it is
  // rejected and never sold from the wrong shelf.
  const erpLine = ({ itemId, quantity, recordId, variantId }: SentLine): Line => {
    if (!recordId) return { itemId, quantity };
    const mapping = mappings.find(
      ({ target }) => target.recordId === recordId && (target.variantId ?? null) === (variantId ?? null),
    );
    return { itemId: mapping?.itemId ?? `unmapped:${recordId}`, quantity };
  };

  const receive = (body: string) => {
    const { event, data } = JSON.parse(body) as { event: string; data: { command: SentCommand } };
    if (event !== "inventory.command") return;
    const { command } = data;
    const { key, orderId, poolId } = command;
    erp.handle({ ...command, lines: totals(command.lines.map(erpLine)) });
    outbox.write((pending) => (pending[key] = { orderId, poolId, key }));
  };

  const server = createServer((request, response) => {
    const answer = (status: number) => response.writeHead(status).end();
    rawBody(request)
      .then((body) => {
        const signature = request.headers["x-cmssy-signature"];
        if (!verify(secret, body, signature as string | undefined, now())) return answer(401);
        receive(body);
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
    pending: () => Object.keys(outbox.read()).length,
    async start() {
      await new Promise<void>((ready, failed) =>
        server.once("error", failed).listen(options.port ?? 0, "127.0.0.1", ready),
      );
      await api(ANNOUNCE, { version: VERSION, contract: CONTRACT });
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
