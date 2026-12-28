import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { openJournal, openMarketplace, readConfig } from "../src/index.mjs";
import { createCmssyModel } from "./cmssy-model.mjs";

const WORKER = fileURLToPath(new URL("./recovery-worker.mjs", import.meta.url));
const PRICE = { amountMinor: 4900, currency: "PLN" };
const CATEGORY = {
  categoryId: "mugs",
  schemaVersion: "2026-01",
  values: [{ fieldId: "material", type: "ENUM", values: ["ceramic"], unit: null, source: "SET" }],
};
const SCOPES = [
  "listings:read",
  "listings:schema",
  "listings:commands",
  "catalog:content",
  "sales:import",
];
const EFFECTS = {
  claimed: "COMMAND_CLAIMED",
  succeeded: "COMMAND_SUCCEEDED",
  unknown: "COMMAND_UNKNOWN",
  sales: "SALE_STORED",
  stockDraws: "STOCK_DRAWN",
};
const WRITE = "marketplace.apply:before";
const TOUCHES = [WRITE, "marketplace.result:before", "marketplace.offer:before"];
const BUSY = /Another run holds the journal of this account/;
const LIMIT_MS = 10_000;

const id = (prefix, n) => prefix + String(n).padStart(23, "0");
const touches = (...runs) =>
  runs.flatMap((run) => run.trace).filter((point) => TOUCHES.includes(point));

function openWorld(t) {
  const root = mkdtempSync(join(tmpdir(), "channel-recovery-"));
  const workspaceId = id("1", 1);
  const integrationId = id("3", 1);
  let at = Date.parse("2026-03-02T09:00:00.000Z");
  const cmssy = createCmssyModel({ clock: () => new Date(at) });
  const running = new Set();
  const requests = [];
  t.after(() => {
    for (const child of running) child.kill("SIGKILL");
    rmSync(root, { recursive: true, force: true });
  });
  cmssy.operator.integration({ workspaceId, integrationId, scopes: SCOPES });
  const api = cmssy.connect({ workspaceId, integrationId });

  function seller(account, name) {
    const accountId = id("2", account);
    const env = {
      CMSSY_API_URL: "https://cmssy.invalid/graphql",
      CMSSY_TOKEN: `ci_${workspaceId}_${integrationId}_${"t".repeat(43)}`,
      CMSSY_ACCOUNT_ID: accountId,
    };
    const { scope } = readConfig(env);
    const dir = join(root, "account-" + account);
    const market = () => openMarketplace({ dir, scope, readOnly: true });
    const { marketplace, account: demo, namespace } = market().identity();
    const source = { marketplace, account: name ?? demo };
    cmssy.operator.assign({ workspaceId, accountId, integrationId, ...source });
    const sent = [];

    function start({ haltAt, withhold, signedInAs = source.account } = {}) {
      const child = fork(WORKER, {
        execArgv: [],
        env: { ...env, RECOVERY_WORKER: JSON.stringify({ dir, haltAt, now: at, signedInAs }) },
      });
      running.add(child);
      const waiting = new Map();
      let asked = 0;
      let halt;
      let failure;
      const exited = once(child, "exit").then(([code, signal]) => {
        running.delete(child);
        const status = signal ?? code;
        const gone = new Error(failure ?? `The connector process is gone (${status})`);
        for (const { reject } of waiting.values()) reject(gone);
        return status;
      });
      const within = (what, wait) => {
        let timer;
        return new Promise((resolve, reject) => {
          const late = new Error(`${what} did not finish within ${LIMIT_MS} ms`);
          timer = setTimeout(reject, LIMIT_MS, late);
          wait(resolve, reject);
        }).finally(() => clearTimeout(timer));
      };
      const send = (message, refused = () => {}) =>
        child.send({ ...message, now: at }, (error) => error && refused(error));
      const call = (op, input) =>
        within(`The ${op} call`, (resolve, reject) => {
          waiting.set(++asked, { resolve, reject });
          send({ call: asked, op, input }, reject);
        });
      const leave = () => within("The connector exit", (resolve) => exited.then(resolve));
      const run = {
        trace: [],
        sync: () => call("sync"),
        observeStock: (input) => call("observeStock", input),
        importSale: (saleId) => call("importSale", saleId),
        buy: (input) => call("buy", input),
        until: (op, input) =>
          new Promise((resolve, reject) => {
            halt = resolve;
            call(op, input).then(
              () => reject(new Error(`The process finished ${op} without reaching its halt`)),
              reject,
            );
          }),
        async kill() {
          child.kill("SIGKILL");
          assert.equal(await leave(), "SIGKILL", "The connector process did not die of the kill.");
          return child.pid;
        },
        async close() {
          send({ close: true });
          assert.equal(await leave(), 0, "A closed connector process must exit cleanly.");
        },
      };
      return within("The connector start", (resolve, reject) => {
        waiting.set("ready", { resolve, reject });
        child.on("message", async (message) => {
          if (message.ready) return resolve(run);
          if (message.failed) return (failure = message.failed);
          if (message.point) return run.trace.push(message.point);
          if (message.halted) return halt?.(message.halted);
          if (message.done) {
            const { resolve: answer, reject: refuse } = waiting.get(message.done);
            waiting.delete(message.done);
            return message.error ? refuse(new Error(message.error)) : answer(message.result);
          }
          const [group, operation] = message.path.split(".");
          sent.push({ point: message.path, input: message.input });
          requests.push(message.input);
          let reply;
          try {
            reply = { result: await api[group][operation](message.input) };
          } catch (error) {
            reply = { error: { code: error.code, message: error.message } };
          }
          if (message.path === withhold) return halt?.(message.path);
          send({ answer: message.ask, ...reply });
        });
      });
    }

    return {
      source,
      namespace,
      start,
      list: (sku) =>
        cmssy.operator.listing({
          workspaceId,
          accountId,
          sku,
          title: "Recovery mug " + sku,
          available: 10,
          category: CATEGORY,
        }),
      submit: (listingId, operation, detail = {}) =>
        cmssy.operator.submit({ workspaceId, listingId, operation, ...detail }),
      sent: (point) => sent.filter((c) => c.point === point).map((c) => c.input),
      calls: () => sent.length,
      targeted: () => requests.filter((input) => {
        const to = input?.document?.source ?? input?.source;
        return input?.accountId === accountId ||
          (to?.account === source.account && to.marketplace === source.marketplace);
      }).length,
      command: (commandId) => cmssy.read.command(workspaceId, commandId),
      listing: (listingId) => cmssy.read.listing(workspaceId, listingId),
      sale: (saleId) => cmssy.read.sale(workspaceId, source, saleId),
      offers: async () => (await market().offers()).items,
      states: (kind) =>
        openJournal({ dir, scope, readOnly: true })
          .entries()
          .filter(([key]) => key.split("/")[2] === kind)
          .map(([, entry]) => entry.state),
      lockOwner: () => readFileSync(join(dir, "journal.lock"), "utf8"),
      locked: () => existsSync(join(dir, "journal.lock")),
      disk: () =>
        ["journal.jsonl", "marketplace.json"].map((file) =>
          existsSync(join(dir, file)) ? readFileSync(join(dir, file), "utf8") : null,
        ),
    };
  }

  return {
    seller,
    advance(ms) {
      at += ms;
    },
    effects: (kind) => cmssy.read.effects(workspaceId, kind),
    settled: () =>
      Object.fromEntries(
        Object.entries(EFFECTS)
          .map(([name, kind]) => [name, cmssy.read.effects(workspaceId, kind).length])
          .filter(([, count]) => count),
      ),
  };
}

describe("channel connector recovery across real processes", () => {
  for (const [marker, point, state, written, status, recovery, settled] of [
    [
      "RECOVERY-BEFORE-WRITE",
      "connector.applying",
      "APPLYING",
      false,
      "UNKNOWN",
      ["marketplace.result:before"],
      { claimed: 1, unknown: 1 },
    ],
    [
      "RECOVERY-ANSWER-LOST",
      "marketplace.apply:after",
      "APPLYING",
      true,
      "SUCCEEDED",
      ["marketplace.result:before", "marketplace.offer:before"],
      { claimed: 1, succeeded: 1 },
    ],
    [
      "RECOVERY-APPLIED",
      "connector.applied",
      "APPLIED",
      true,
      "SUCCEEDED",
      ["marketplace.offer:before"],
      { claimed: 1, succeeded: 1 },
    ],
  ])
    it(`blocks a second worker while the first lives and settles the command once after it is killed at ${point}`, async (t) => {
      const world = openWorld(t);
      const shop = world.seller(1);
      const listingId = shop.list(marker);
      const commandId = shop.submit(listingId, "PUBLISH", { price: PRICE });
      const marked = written ? [marker] : [];
      const skus = async () => (await shop.offers()).map((offer) => offer.sku);

      const doomed = await shop.start({ haltAt: point });
      assert.equal(await doomed.until("sync"), point);
      const halted = { disk: shop.disk(), calls: shop.calls() };
      assert.deepEqual(
        [shop.states("command"), await skus()],
        [[state], marked],
        `Precondition: at ${point} the journal on disk says ${state} and the marketplace write ${written ? "is" : "is not"} durable.`,
      );

      await assert.rejects(
        shop.start(),
        BUSY,
        "A second worker started while the first one was alive. The journal lock names a living process, so two runs would settle the same command.",
      );
      assert.deepEqual(
        [shop.disk(), shop.calls()],
        [halted.disk, halted.calls],
        "The refused worker changed the journal or the marketplace, or called Cmssy, before it noticed the lock.",
      );

      const pid = await doomed.kill();
      assert.equal(
        shop.lockOwner(),
        String(pid),
        "Precondition: a killed process releases nothing, so the lock still names it and the next start has to take it over.",
      );
      const next = await shop.start();
      const summary = await next.sync();
      await next.close();
      const again = await shop.start();
      await again.sync();
      await again.close();

      assert.equal(
        shop.command(commandId).status,
        status,
        `After a kill at ${point} the journal is the only memory of the write. APPLYING without a result under the request key is unknown, a stored result is reported as it stands.`,
      );
      assert.deepEqual(summary.needsOperator, written ? [] : [commandId]);
      assert.deepEqual(
        [await skus(), touches(doomed).filter((touch) => touch === WRITE).length],
        [marked, marked.length],
        "Only the marked offer of this run may exist, written by the killed process and by no one else.",
      );
      assert.deepEqual(
        [touches(next), touches(again)],
        [recovery, []],
        "The restart may only read: the result by its request key when the journal holds none, then the offer. It must never send the write again, and a settled command needs no marketplace call.",
      );
      const [offer] = await shop.offers();
      assert.equal(shop.listing(listingId).offer?.externalOfferId, offer?.id);
      assert.equal(shop.sent("listings.claimCommand").length, 1);
      assert.deepEqual(
        world.settled(),
        settled,
        "One claim and one settlement, made with the lease of the killed process.",
      );
    });

  it("refuses a worker signed in to the marketplace as the seller of another account and leaves both accounts as they were", async (t) => {
    const world = openWorld(t);
    const shop = world.seller(1);
    const other = world.seller(2, "seller-2");
    shop.submit(shop.list("RECOVERY-OWNER"), "PUBLISH", { price: PRICE });
    for (const account of [shop, other]) {
      const run = await account.start();
      await run.sync();
      await run.close();
    }
    const commandId = other.submit(other.list("RECOVERY-WRONG-SELLER"), "PUBLISH", {
      price: PRICE,
    });
    const state = () => ({
      disks: [other.disk(), shop.disk()],
      locked: [other.locked(), shop.locked()],
      command: other.command(commandId).status,
      settled: world.settled(),
      asked: [other.calls() - other.sent("sales.check").length, shop.calls()],
    });
    const before = state();
    assert.deepEqual(
      [before.locked, before.command, before.settled],
      [[false, false], "PENDING", { claimed: 1, succeeded: 1 }],
      "Precondition: both accounts ran cleanly as their own sellers and the second one has an open command to take.",
    );

    await assert.rejects(
      other.start({ signedInAs: shop.source.account }),
      /Marketplace identity does not match CMSSY_ACCOUNT_ID/,
      "A worker whose marketplace session belongs to the seller of another account started. Its sales would be imported for that account and its commands applied to the wrong shop.",
    );
    assert.deepEqual(
      other.sent("sales.check").at(-1).source,
      { marketplace: "demo-market", account: "seller-1" },
      "Precondition: the refused worker asked Cmssy who owns the seller it was signed in as, and that seller is the first account's.",
    );
    assert.deepEqual(
      state(),
      before,
      "The refused worker wrote to a journal or a marketplace, kept the journal lock, claimed a command or called Cmssy for more than the account check.",
    );

    const run = await other.start();
    await run.sync();
    await run.close();
    assert.deepEqual(
      [other.command(commandId).status, world.settled()],
      ["SUCCEEDED", { claimed: 2, succeeded: 2 }],
      "The same account signed in as its own seller must still take the command the refused worker left open.",
    );
  });

  it("fails the halt, the call in flight and every later call when the process dies after it started", async (t) => {
    const world = openWorld(t);
    const shop = world.seller(1);
    shop.submit(shop.list("RECOVERY-GONE"), "PUBLISH", { price: PRICE });
    const doomed = await shop.start({ haltAt: WRITE });
    const lost = assert.rejects(
      doomed.until("sync"),
      /The connector process is gone \(SIGKILL\)/,
      "A call was in flight when its process died and nothing told the caller. The test would wait for an answer that cannot come.",
    );
    await doomed.kill();
    await lost;
    await assert.rejects(
      doomed.sync(),
      { code: "ERR_IPC_CHANNEL_CLOSED" },
      "A call sent to a dead process must fail on the closed channel instead of waiting for an answer.",
    );
  });

  it("stores a delayed sale once on the ended offer that sold it when the process dies before the answer, and leaves a second account alone", async (t) => {
    const world = openWorld(t);
    const other = world.seller(2, "seller-2");
    const foreign = other.list("RECOVERY-OTHER");
    other.submit(foreign, "PUBLISH", { price: PRICE });
    const neighbour = await other.start();
    await neighbour.sync();
    await neighbour.close();
    const untouched = () => [other.disk(), other.listing(foreign), other.targeted()];
    const before = untouched();
    assert.ok(other.targeted() > 0, "The neighbour received account-scoped requests during setup");

    const shop = world.seller(1);
    const sold = shop.list("RECOVERY-SALE");
    const kept = shop.list("RECOVERY-SALE");
    shop.submit(sold, "PUBLISH", { price: PRICE });
    shop.submit(kept, "PUBLISH", { price: PRICE });
    const setup = await shop.start();
    await setup.sync();
    const offerId = shop.listing(sold).offer.externalOfferId;
    await setup.observeStock({ listingId: sold, externalOfferId: offerId });
    shop.submit(sold, "UPDATE_STOCK", { quantity: 5 });
    await setup.sync();
    world.advance(60_000);
    const sale = await setup.buy({ offerId, quantity: 2 });
    world.advance(500);
    const end = shop.submit(sold, "END");
    await setup.sync();
    await setup.close();
    world.advance(60_000);
    assert.deepEqual(
      [
        shop.command(end).status,
        shop.listing(sold).offer,
        typeof shop.listing(kept).offer?.externalOfferId,
        other.listing(foreign).offer?.externalOfferId,
      ],
      ["SUCCEEDED", null, "string", offerId],
      "Precondition: the sold offer ended before the import, a live offer shares its SKU, and the second account holds an offer under the same key.",
    );

    const doomed = await shop.start({ withhold: "sales.import" });
    assert.equal(await doomed.until("importSale", sale.id), "sales.import");
    assert.deepEqual(
      [world.settled().sales, shop.states("sale")],
      [1, ["SENDING"]],
      "Precondition: Cmssy stored the sale, the answer never left, and the journal on disk still says the import is in flight.",
    );
    await doomed.kill();
    const next = await shop.start();
    const view = await next.importSale(sale.id);
    await next.close();
    const later = await shop.start();
    const replayed = await later.importSale(sale.id);
    await later.close();

    assert.deepEqual(
      [
        shop.sent("sales.import").map(({ document }) => document.saleId),
        shop.sent("sales.result"),
      ],
      [[sale.id], [{ source: shop.source, saleId: sale.id, offerSource: true }]],
      "An import in flight at the kill is recovered by reading its result under the same seller and sale ID. Sending it again leans on Cmssy to deduplicate a write.",
    );
    const stored = shop.sale(sale.id);
    assert.equal(
      stored.soldAt,
      "2026-03-02T09:01:00.000Z",
      "A sale carries the time the marketplace sold it. With the import time it falls after the end of its offer and matches nothing.",
    );
    assert.deepEqual(
      stored.lines.map((line) => [line.status, line.listingId, line.offer]),
      [["MATCHED", sold, { namespace: shop.namespace, externalOfferId: offerId }]],
      "The ended offer and the live one share a SKU, and the second account shares the offer key. Only the seller, the offer key and the sale time name the listing.",
    );
    assert.deepEqual(
      [view, replayed],
      Array(2).fill({
        saleId: sale.id,
        status: "IMPORTED",
        orderId: stored.orderId,
        offers: ["MATCHED"],
      }),
      "Every replay answers with the order Cmssy created for the first import.",
    );
    assert.deepEqual(
      world.effects("STOCK_DRAWN").map((draw) => [draw.saleId, draw.listingId, draw.quantity]),
      [[sale.id, sold, 2]],
      "One sale draws stock once, however many processes replay it.",
    );
    assert.deepEqual(
      world.settled(),
      { claimed: 5, succeeded: 5, sales: 1, stockDraws: 1 },
      "Importing a sale claims and settles no command on either account.",
    );
    assert.deepEqual(touches(doomed, next, later), []);
    assert.deepEqual(
      [shop.listing(sold).available, other.listing(foreign).available],
      [8, 10],
    );
    assert.deepEqual(
      untouched(),
      before,
      "The second account's journal, marketplace, listing or Cmssy calls changed while only the first account worked.",
    );
  });
});
