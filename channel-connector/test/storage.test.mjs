import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { MarketplaceError, openJournal, openMarketplace } from "../src/index.mjs";
import { MUG, PLN } from "./world.mjs";

function tmp(t) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), "channel-storage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const file = (dir) => join(dir, "journal.jsonl");

test("keeps the last entry of every key across a restart", (t) => {
  const dir = tmp(t);
  const first = openJournal({ dir, scope: "s1" });
  first.put("a", { state: "CLAIMING" });
  first.put("b", { state: "DONE" });
  first.put("a", { state: "CLAIMED" });
  first.close();
  const second = openJournal({ dir, scope: "s1" });
  t.after(() => second.close());
  assert.deepEqual(second.entries(), [
    ["a", { state: "CLAIMED" }],
    ["b", { state: "DONE" }],
  ]);
});

test("drops a torn last line and appends cleanly after it", (t) => {
  const dir = tmp(t);
  const first = openJournal({ dir, scope: "s1" });
  first.put("a", { state: "CLAIMED" });
  first.close();
  fs.appendFileSync(file(dir), '{"key":"b","entry":{"state":"APPL');
  const second = openJournal({ dir, scope: "s1" });
  assert.equal(second.get("b"), undefined);
  second.put("c", { state: "DONE" });
  second.close();
  const third = openJournal({ dir, scope: "s1" });
  t.after(() => third.close());
  assert.deepEqual(
    third.entries(),
    [
      ["a", { state: "CLAIMED" }],
      ["c", { state: "DONE" }],
    ],
    "The entry written after a torn line was lost: the fragment was left in the file and the next line was glued to it.",
  );
});

test("refuses a journal that is damaged before its last line", (t) => {
  const dir = tmp(t);
  const first = openJournal({ dir, scope: "s1" });
  first.put("a", { state: "CLAIMED" });
  first.close();
  fs.appendFileSync(file(dir), "not json\n");
  assert.throws(() => openJournal({ dir, scope: "s1" }), /corrupt at line 3/);
  assert.equal(
    fs.existsSync(join(dir, "journal.lock")),
    false,
    "A refused journal kept its lock, so the next start would blame another run.",
  );
});

test("refuses the journal of another workspace or account", (t) => {
  const dir = tmp(t);
  openJournal({ dir, scope: "s1" }).close();
  assert.throws(() => openJournal({ dir, scope: "s2" }), /another workspace or account/);
  assert.throws(
    () => openJournal({ dir, scope: "s2", readOnly: true }),
    /another workspace or account/,
  );
});

test("lets one writer in and takes over the lock of a dead process", (t) => {
  const dir = tmp(t);
  const first = openJournal({ dir, scope: "s1" });
  assert.throws(() => openJournal({ dir, scope: "s1" }), /Another run holds the journal/);
  first.close();
  fs.writeFileSync(join(dir, "journal.lock"), "2147483646");
  const second = openJournal({ dir, scope: "s1" });
  second.close();
});

test("a read-only journal creates and changes nothing", (t) => {
  const dir = join(tmp(t), "missing");
  const journal = openJournal({ dir, scope: "s1", readOnly: true });
  assert.deepEqual(journal.entries(), []);
  assert.throws(() => journal.put("a", {}), /read-only/);
  assert.equal(fs.existsSync(dir), false);
});

const create = { type: "CREATE", offer: { ...MUG, price: PLN(4900) } };

test("a repeated request key returns the first result after a restart", async (t) => {
  const dir = tmp(t);
  const first = await openMarketplace({ dir, scope: "s1" }).apply("k1", create);
  const reopened = openMarketplace({ dir, scope: "s1" });
  const second = await reopened.apply("k1", { ...create, offer: { ...MUG, title: "Other" } });
  assert.deepEqual(second, first);
  assert.deepEqual(await reopened.result("k1"), first);
  assert.equal(await reopened.result("k2"), null);
  const { items } = await reopened.offers();
  assert.deepEqual(
    items.map((offer) => [offer.id, offer.title]),
    [["offer-1", "Blue mug"]],
    "The same request key created a second offer.",
  );
});

test("a quantity write needs the version that was read", async (t) => {
  const market = openMarketplace({ dir: tmp(t), scope: "s1" });
  const { externalOfferId: offerId } = await market.apply("k1", create);
  await market.apply("k2", { type: "QUANTITY", offerId, quantity: 5, ifVersion: "v1" });
  const seen = await market.offer(offerId);
  assert.deepEqual([seen.quantity, seen.version], [5, "v-2"]);
  await assert.rejects(
    market.apply("k3", { type: "QUANTITY", offerId, quantity: 9, ifVersion: "v1" }),
    (error) => error instanceof MarketplaceError && error.code === "VERSION_MISMATCH",
  );
  assert.equal((await market.offer(offerId)).quantity, 5);
  assert.equal(
    await market.result("k3"),
    null,
    "A refused write left a result under its key, so a later read would report it as applied.",
  );
});

test("a refused write leaves no trace and an ended offer takes no write", async (t) => {
  const market = openMarketplace({ dir: tmp(t), scope: "s1" });
  await assert.rejects(
    market.apply("k1", { type: "CREATE", offer: { ...MUG, values: [], price: PLN(1) } }),
    (error) => error.code === "INVALID_FIELD" && error.field === "material",
  );
  assert.deepEqual((await market.offers()).items, []);
  const { externalOfferId: offerId } = await market.apply("k2", create);
  await market.apply("k3", { type: "STATE", offerId, state: "ENDED" });
  await assert.rejects(
    market.apply("k4", { type: "PRICE", offerId, price: PLN(1) }),
    (error) => error.code === "ENDED",
  );
});

test("a price write is compared with the observation it carries", async (t) => {
  const dir = tmp(t);
  let now = Date.parse("2026-12-01T10:00:00Z");
  const open = () => openMarketplace({ dir, scope: "s1", clock: () => new Date(now) });
  const market = open();
  const { externalOfferId: offerId } = await market.apply("k1", create);
  const price = (amountMinor, observed) => ({ type: "PRICE", offerId, price: PLN(amountMinor), observed });
  const live = async () => (await market.offer(offerId)).price;
  await market.apply("first", price(5000, null));
  assert.deepEqual(
    await live(),
    PLN(5000),
    "A null observation is the first explicit update: nothing to compare with, the write must go through.",
  );
  const original = await market.apply("guarded", price(5100, PLN(5000)));
  assert.deepEqual(await live(), PLN(5100));
  for (const stale of [PLN(5000), { amountMinor: 5100, currency: "EUR" }]) {
    await assert.rejects(
      market.apply("stale-" + stale.currency, price(5200, stale)),
      (error) => error instanceof MarketplaceError && error.code === "PRICE_CONFLICT",
      `The offer shows 5100 PLN and the command last saw ${stale.amountMinor} ${stale.currency}: the write must be refused as a price conflict.`,
    );
    assert.equal(
      await market.result("stale-" + stale.currency),
      null,
      "A refused price write left a result under its key, so recovery would report it as applied.",
    );
  }
  assert.deepEqual(await live(), PLN(5100), "A refused price write changed the offer.");
  const first = await market.apply("same", price(5100, PLN(4900)));
  assert.equal(
    first.externalOfferId,
    offerId,
    "The offer already shows the target, so a stale observation is no conflict.",
  );
  await market.apply("moved", price(5300, PLN(5100)));
  now += 60_000;
  const restarted = open();
  assert.deepEqual(
    await restarted.apply("guarded", price(5100, PLN(5000))),
    original,
    "A repeated key must return its first result. Comparing again would refuse a write that already happened.",
  );
  assert.deepEqual(await restarted.result("guarded"), original);
  assert.deepEqual((await restarted.offer(offerId)).price, PLN(5300), "A repeated key wrote the price a second time.");
  for (const malformed of [{}, { amountMinor: 0, currency: "PLN" }, "5300 PLN"])
    await assert.rejects(
      market.apply("bad-" + JSON.stringify(malformed), price(5400, malformed)),
      (error) => error.code === "INVALID_FIELD" && error.field === "price",
      `Observation ${JSON.stringify(malformed)} cannot be compared, so it must not count as a match.`,
    );
  assert.deepEqual(await live(), PLN(5300));
});

test("refuses the marketplace state of another scope", (t) => {
  const dir = tmp(t);
  openMarketplace({ dir, scope: "s1" }).seed({ ...MUG });
  assert.throws(() => openMarketplace({ dir, scope: "s2" }), /another workspace or account/);
});

test("a failed save leaves no receipt in memory", async (t) => {
  const dir = tmp(t);
  const market = openMarketplace({ dir, scope: "s1" });
  fs.mkdirSync(join(dir, "marketplace.json"));
  await assert.rejects(market.apply("failed", { type: "CREATE", offer: { ...MUG, price: null } }));
  assert.equal(await market.result("failed"), null);
  assert.deepEqual((await market.offers()).items, []);
});

test("rejects fractional and invalid purchases before changing stock", async (t) => {
  const market = openMarketplace({ dir: tmp(t), scope: "s1" });
  const { id } = market.seed({ ...MUG, quantity: 5, price: PLN(100) });
  for (const n of [NaN, 1.5, "2", Infinity])
    assert.throws(() => market.buy(id, n), MarketplaceError);
  assert.equal((await market.offer(id)).quantity, 5);
});

test("a purchase invalidates a pending replenishment on a sibling offer", async (t) => {
  const market = openMarketplace({ dir: tmp(t), scope: "s1" });
  const a = market.seed({ ...MUG, price: PLN(100), quantity: 12 });
  const b = market.seed({ ...MUG, price: PLN(100) });
  market.buy(a.id, 3);
  await assert.rejects(market.apply("stock", {
    type: "QUANTITY", offerId: b.id, quantity: 12, ifVersion: b.version,
  }), { code: "VERSION_MISMATCH" });
  assert.equal((await market.offer(b.id)).quantity, 0);
});

test("persists the rename to the marketplace directory before returning", async (t) => {
  const dir = tmp(t);
  const market = openMarketplace({ dir, scope: "s1" });
  const sync = fs.fsyncSync;
  let durable = false;
  t.mock.method(fs, "fsyncSync", (fd) => {
    if (fs.fstatSync(fd).isDirectory() && fs.existsSync(join(dir, "marketplace.json"))) durable = true;
    return sync(fd);
  });
  await market.apply("create", create);
  assert.equal(durable, true);
});

test("failed directory sync never rolls back a visible rename", async (t) => {
  const dir = tmp(t);
  const market = openMarketplace({ dir, scope: "s1" });
  const sync = fs.fsyncSync;
  const fault = t.mock.method(fs, "fsyncSync", (fd) => {
    if (fs.fstatSync(fd).isDirectory()) throw new Error("sync failed");
    return sync(fd);
  });
  await assert.rejects(market.apply("original", create), /sync failed/);
  fault.mock.restore();
  await market.apply("next", create);
  const reopened = openMarketplace({ dir, scope: "s1" });
  assert.equal((await reopened.result("original"))?.externalOfferId, "offer-1");
  assert.equal((await reopened.result("next"))?.externalOfferId, "offer-2");
});
