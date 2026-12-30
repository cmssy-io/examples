import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MarketplaceError, plan, saleDocument } from "../src/index.mjs";
import { ACCOUNT, createWorld, MUG, PLN, TOKEN, WORKSPACE } from "./world.mjs";

const count = (world, name) => world.cmssy.calls.filter((call) => call === name).length;
const offers = async (world) => (await world.marketplace.offers()).items;
const tick = (world, seconds) => {
  for (let i = 0; i < seconds; i++) world.clock();
};
async function queued(world, listing = { ...MUG, price: PLN(4900) }) {
  await world.ready();
  const listingId = world.operator.createListing(listing);
  const { commandId } = world.operator.queue(listingId, "PUBLISH", "publish-1");
  return { listingId, commandId };
}

test("announces once, reports the categories once and answers a schema request", async (t) => {
  const world = createWorld(t);
  assert.deepEqual(await world.connector.sync(), {
    announced: true,
    categories: true,
    schemas: 0,
    commands: [],
    needsOperator: [],
  });
  world.operator.requestSchema("mugs");
  const second = await world.connector.sync();
  assert.deepEqual(
    [second.announced, second.categories, second.schemas],
    [false, false, 1],
  );
  assert.deepEqual(
    await world.cmssy.listings.effectiveCapabilities({ accountId: ACCOUNT }),
    {
      assignmentRevision: 1,
      contractVersion: 1,
      declarationRevision: 1,
      operations: ["PUBLISH", "UPDATE_CONTENT", "UPDATE_PRICE", "UPDATE_STOCK", "END", "IMPORT"].map(
        (operation) => ({ operation, kinds: ["SIMPLE"] }),
      ),
      priceContractVersion: 2,
      stockContractVersion: 3,
      status: "READY",
    },
  );
  assert.equal((await world.connector.sync()).schemas, 0);
});

test("a lost announcement or category answer is settled by the next scan, not sent twice", async (t) => {
  const world = createWorld(t);
  world.failOnce("cmssy.announceCapabilities:after");
  await assert.rejects(world.connector.sync(), /connection reset/);
  world.failOnce("cmssy.reportCategories:after");
  await assert.rejects(world.connector.sync(), /connection reset/);
  const third = await world.connector.sync();
  assert.deepEqual([third.announced, third.categories], [false, true]);
  assert.equal(count(world, "announceCapabilities"), 1);
  const { generation } = await world.cmssy.listings.schemaRequests({ accountId: ACCOUNT });
  assert.equal(
    generation,
    1,
    "The replayed category page was sent on the new generation, so Cmssy took it for a second snapshot or refused it.",
  );
});

test("publishes once and reports the price the marketplace shows, not the one it was sent", async (t) => {
  const world = createWorld(t);
  const { listingId, commandId } = await queued(world);
  const original = world.marketplace.offer;
  let moved = false;
  world.marketplace.offer = async (offerId) => {
    if (!moved) await world.marketplace.apply("seller-edit", { type: "PRICE", offerId, price: PLN(5100) });
    moved = true;
    return original(offerId);
  };
  const summary = await world.connector.sync();
  assert.deepEqual(summary.commands, [
    { commandId, operation: "PUBLISH", state: "DONE", outcome: "SUCCEEDED" },
  ]);
  const listing = world.operator.listing(listingId);
  assert.deepEqual(
    [listing.bindings.length, listing.bindings[0].externalOfferId, listing.price.observed.amountMinor, listing.price.conflict],
    [1, "offer-1", 5100, true],
    "Cmssy was told the requested 4900 although the marketplace shows 5100: the report echoed the command instead of a read.",
  );
  assert.equal(world.operator.command(commandId).status, "SUCCEEDED");
  assert.equal((await offers(world)).length, 1);
});

test("changes a quantity only on the version Cmssy saw and reports what was read back", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 12);
  const reading = await world.connector.observeStock({ listingId, externalOfferId: offerId });
  assert.deepEqual([reading.quantity, reading.sourceVersion, reading.reconciled], [0, "v1", true]);
  const first = world.operator.queue(listingId, "UPDATE_STOCK", "stock-1");
  await world.connector.sync();
  assert.equal(world.operator.command(first.commandId).status, "SUCCEEDED");
  const seen = await world.marketplace.offer(offerId);
  assert.deepEqual(
    [seen.quantity, world.operator.listing(listingId).stock],
    [12, { observedQuantity: 12, sourceVersion: seen.version, confirmedAt: world.operator.listing(listingId).stock.confirmedAt, reconciledThrough: null }],
  );

  await world.connector.observeStock({ listingId, externalOfferId: offerId });
  world.operator.setOnHand("MUG-1", 5);
  const second = world.operator.queue(listingId, "UPDATE_STOCK", "stock-2");
  world.marketplace.buy(offerId, 1);
  await world.connector.sync();
  assert.deepEqual(
    [world.operator.command(second.commandId).status, world.operator.command(second.commandId).error, (await world.marketplace.offer(offerId)).quantity],
    ["REJECTED", { code: "REJECTED", field: null }, 11],
    "A quantity was written over a sale the command did not know about: the write was not conditional on the version.",
  );
});

test("reports the quantity left after a sale that landed between the write and the read", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 12);
  await world.connector.observeStock({ listingId, externalOfferId: offerId });
  const { commandId } = world.operator.queue(listingId, "UPDATE_STOCK", "stock-1");
  world.failOnce("connector.applied", new Error("stopped before the read"));
  await assert.rejects(world.connector.sync(), /stopped before the read/);
  world.marketplace.buy(offerId, 3);
  await world.connector.sync();
  assert.deepEqual(
    [world.operator.command(commandId).status, world.operator.listing(listingId).stock.observedQuantity],
    ["SUCCEEDED", 9],
    "Cmssy was told the 12 it asked for although 3 were sold before the read: the report echoed the command.",
  );
});

test("leaves a command alone until its retryAfter has passed", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  const open = world.cmssy.listings.openCommands;
  const delayed = (seconds) => async (args) => {
    const page = await open(args);
    const retryAfter = new Date(world.clock().getTime() + seconds * 1000).toISOString();
    return { ...page, items: page.items.map((item) => ({ ...item, retryAfter })) };
  };
  world.cmssy.listings.openCommands = delayed(600);
  assert.deepEqual((await world.connector.sync()).commands, []);
  assert.equal(count(world, "claimCommand"), 0);
  world.cmssy.listings.openCommands = delayed(-600);
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "PUBLISH", state: "DONE", outcome: "SUCCEEDED" },
  ]);
});

test("a sale that is not imported yet withholds the proof needed to raise a quantity", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 12);
  await world.connector.observeStock({ listingId, externalOfferId: offerId });
  world.operator.queue(listingId, "UPDATE_STOCK", "stock-1");
  await world.connector.sync();
  const sale = world.marketplace.buy(offerId, 2);
  const open = await world.connector.observeStock({ listingId, externalOfferId: offerId });
  assert.equal(open.reconciled, false);
  assert.throws(() => world.operator.queue(listingId, "UPDATE_STOCK", "stock-2"), { code: "UNAVAILABLE" });
  await world.connector.importSale(sale.id);
  const covered = await world.connector.observeStock({ listingId, externalOfferId: offerId });
  assert.deepEqual([covered.quantity, covered.reconciled], [10, true]);

  const read = world.marketplace.offer;
  let reads = 0;
  world.marketplace.offer = (id) => {
    if (++reads === 2) world.marketplace.buy(offerId, 1);
    return read(id);
  };
  const raced = await world.connector.observeStock({ listingId, externalOfferId: offerId });
  assert.deepEqual(
    [raced.quantity, raced.reconciled],
    [9, false],
    "A sale made after the sales were listed was declared imported: the two offer reads were not compared.",
  );
});

test("updates content and price, then ends the offer", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.edit(listingId, { title: "Blue mug 300 ml", price: PLN(5200) });
  const states = [];
  for (const operation of ["UPDATE_CONTENT", "UPDATE_PRICE", "END"]) {
    world.operator.queue(listingId, operation, operation + "-1");
    states.push(...(await world.connector.sync()).commands);
  }
  assert.deepEqual(
    states.map((c) => [c.operation, c.state, c.outcome]),
    [
      ["UPDATE_CONTENT", "DONE", "SUCCEEDED"],
      ["UPDATE_PRICE", "DONE", "SUCCEEDED"],
      ["END", "DONE", "SUCCEEDED"],
    ],
  );
  const ended = await world.marketplace.offer(offerId);
  assert.deepEqual(
    [ended.title, ended.price, ended.state],
    ["Blue mug 300 ml", PLN(5200), "ENDED"],
  );
  const listing = world.operator.listing(listingId);
  assert.deepEqual(
    [listing.observedState, listing.price.observed.amountMinor, listing.bindings[0].validTo !== null],
    ["ENDED", 5200, true],
  );
});

test("plans only the operations and contract versions it declared", () => {
  const content = { title: "Blue mug", attributes: [{ key: "sku", value: "MUG-1" }] };
  const base = { categoryId: "mugs", values: MUG.values, content };
  const bound = { namespace: "demo-offers", externalOfferId: "offer-1" };
  const stock = { quantity: 3, sourceVersion: "v1" };
  const cases = [
    ["PUBLISH", 1, base, "CREATE"],
    ["PUBLISH", 2, { ...base, price: PLN(4900) }, "CREATE"],
    ["PUBLISH", 2, base, "REJECTED"],
    ["PUBLISH", 3, base, "UNSUPPORTED"],
    ["PUBLISH", 1, { ...base, ...bound }, "REJECTED"],
    ["PUBLISH", 1, { ...base, content: {} }, "REJECTED"],
    ["UPDATE_CONTENT", 1, { ...base, ...bound }, "CONTENT"],
    ["UPDATE_CONTENT", 1, base, "REJECTED"],
    ["UPDATE_CONTENT", 1, { ...base, ...bound, namespace: "other-market" }, "REJECTED"],
    ["UPDATE_PRICE", 2, { ...bound, price: { ...PLN(5200), observed: null } }, "PRICE"],
    ["UPDATE_PRICE", 1, { ...bound, price: { ...PLN(5200), observed: null } }, "UNSUPPORTED"],
    ["UPDATE_PRICE", 2, { ...bound, price: { amountMinor: 52.5, currency: "PLN", observed: null } }, "REJECTED"],
    ["UPDATE_STOCK", 3, { ...bound, stock }, "QUANTITY"],
    ["UPDATE_STOCK", 3, { ...bound, stock: { ...stock, quantity: -1 } }, "REJECTED"],
    ["UPDATE_STOCK", 3, { ...bound, stock: { quantity: 3 } }, "REJECTED"],
    ["UPDATE_STOCK", 1, { ...bound, stock }, "UNSUPPORTED"],
    ["END", 1, bound, "STATE"],
    ["PAUSE", 1, bound, "UNSUPPORTED"],
    ["RESUME", 1, bound, "UNSUPPORTED"],
  ];
  for (const [operation, contractVersion, payload, expected] of cases) {
    const planned = plan({ operation, contractVersion }, payload, "demo-offers");
    assert.equal(
      planned.action?.type ?? planned.reject.errorCode,
      expected,
      `${operation} at contract ${contractVersion} with ${JSON.stringify(payload)}`,
    );
  }
  assert.deepEqual(plan({ operation: "UPDATE_STOCK", contractVersion: 3 }, { ...bound, stock }, "demo-offers"), {
    action: { type: "QUANTITY", offerId: "offer-1", quantity: 3, ifVersion: "v1" },
  });
  assert.deepEqual(
    plan({ operation: "PUBLISH", contractVersion: 2 }, { ...base, price: { ...PLN(4900), taxRate: 23 } }, "demo-offers").action.offer,
    { sku: "MUG-1", title: "Blue mug", description: null, media: [], attributes: content.attributes, categoryId: "mugs", values: MUG.values, price: PLN(4900) },
  );
});

test("a claim that never reached Cmssy is claimed again, a lost lease goes to the operator", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.failOnce("cmssy.claimCommand:before");
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "PUBLISH", state: "REFUSED", reason: "NOT_CLAIMED" },
  ]);
  assert.equal((await world.connector.sync()).commands[0].state, "DONE");

  const lost = createWorld(t);
  const second = await queued(lost);
  lost.failOnce("cmssy.claimCommand:after");
  const summary = await lost.connector.sync();
  assert.deepEqual(summary.commands, [
    { commandId: second.commandId, operation: "PUBLISH", state: "UNKNOWN", reason: "LEASE_LOST" },
  ]);
  assert.deepEqual(summary.needsOperator, [second.commandId]);
  assert.equal(lost.entry(second.commandId).applied, false);
  assert.deepEqual((await lost.connector.sync()).commands, []);
  assert.deepEqual(
    [count(lost, "claimCommand"), (await offers(lost)).length],
    [1, 0],
    "A command whose lease answer was lost was claimed or applied again without an operator.",
  );
});

test("a refused claim leaves no effect and is offered again", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.failOnce("cmssy.claimCommand:before", Object.assign(new Error("busy"), { code: "CONFLICT" }));
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "PUBLISH", state: "REFUSED", reason: "CONFLICT" },
  ]);
  assert.equal((await offers(world)).length, 0);
  assert.equal((await world.connector.sync()).commands[0].state, "DONE");
});

test("a write with no answer and no trace is reported UNKNOWN and never sent again", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  let writes = 0;
  const apply = world.marketplace.apply;
  world.marketplace.apply = (...args) => (writes++, apply(...args));
  world.failOnce("marketplace.apply:before");
  const summary = await world.connector.sync();
  assert.deepEqual(summary.commands, [
    { commandId, operation: "PUBLISH", state: "UNKNOWN", reason: "WRITE_OUTCOME_UNKNOWN" },
  ]);
  assert.equal(world.operator.command(commandId).status, "UNKNOWN");
  world.restart();
  world.marketplace.apply = (...args) => (writes++, apply(...args));
  const next = await world.connector.sync();
  assert.deepEqual([next.commands, next.needsOperator], [[], [commandId]]);
  assert.equal(
    writes,
    1,
    "The marketplace write was repeated after an unknown outcome. Only an operator may decide that.",
  );
});

test("a marketplace answer lost after the write is found by its request key", async (t) => {
  const world = createWorld(t);
  const { commandId, listingId } = await queued(world);
  world.failOnce("marketplace.apply:after");
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "PUBLISH", state: "DONE", outcome: "SUCCEEDED" },
  ]);
  assert.deepEqual(
    [(await offers(world)).length, world.operator.listing(listingId).bindings.length],
    [1, 1],
  );
});

test("a process that stops at any step leaves one offer at most and one settled command", async (t) => {
  const steps = {
    "connector.claiming": ["DONE", 1, "SUCCEEDED"],
    "cmssy.claimCommand:after": ["UNKNOWN", 0, "CLAIMED"],
    "connector.claimed": ["DONE", 1, "SUCCEEDED"],
    "connector.applying": ["UNKNOWN", 0, "UNKNOWN"],
    "marketplace.apply:after": ["DONE", 1, "SUCCEEDED"],
    "connector.applied": ["DONE", 1, "SUCCEEDED"],
    "connector.reporting": ["DONE", 1, "SUCCEEDED"],
    "cmssy.reportCommand:after": ["DONE", 1, "SUCCEEDED"],
  };
  for (const [point, expected] of Object.entries(steps)) {
    const world = createWorld(t);
    const { commandId, listingId } = await queued(world);
    world.stopAt(point);
    await assert.rejects(world.connector.sync(), /process stopped/, point);
    world.restart();
    await world.connector.sync();
    await world.connector.sync();
    assert.deepEqual(
      [world.entry(commandId).state, (await offers(world)).length, world.operator.command(commandId).status],
      expected,
      `After a stop at ${point} the restart ended in another state, created a second offer or left the command unsettled.`,
    );
    assert.equal(world.operator.listing(listingId).bindings.length, expected[1]);
  }
});

test("an expired lease is never written on, and a refused report goes to the operator", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.stopAt("connector.claimed");
  await assert.rejects(world.connector.sync());
  tick(world, 275);
  world.restart();
  const summary = await world.connector.sync();
  assert.deepEqual(summary.commands, [
    { commandId, operation: "PUBLISH", state: "UNKNOWN", reason: "LEASE_EXPIRED" },
  ]);
  assert.deepEqual(
    [(await offers(world)).length, world.entry(commandId).applied],
    [0, false],
    "An offer was created on a lease with under 30 seconds left, which Cmssy may already treat as abandoned.",
  );

  const late = createWorld(t);
  const second = await queued(late);
  late.stopAt("connector.applied");
  await assert.rejects(late.connector.sync());
  tick(late, 310);
  late.restart();
  assert.deepEqual((await late.connector.sync()).commands, [
    { commandId: second.commandId, operation: "PUBLISH", state: "UNKNOWN", reason: "REPORT_REFUSED" },
  ]);
  assert.deepEqual(
    [late.entry(second.commandId).applied, late.entry(second.commandId).code],
    [true, "CONFLICT"],
  );
});

test("a marketplace refusal is reported as REJECTED with its reason", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.failOnce("marketplace.apply:before", new MarketplaceError("RATE_LIMITED", { retryAfterSeconds: 30 }));
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "PUBLISH", state: "DONE", outcome: "REJECTED" },
  ]);
  const rejected = world.operator.command(commandId);
  assert.deepEqual(
    [rejected.status, rejected.error, Date.parse(rejected.retryAfter) > world.clock().getTime()],
    ["REJECTED", { code: "RATE_LIMITED", field: null }, true],
  );

  const invalid = createWorld(t);
  const second = await queued(invalid, { ...MUG, title: "Glass mug", price: PLN(100) });
  invalid.failOnce("marketplace.apply:before", new MarketplaceError("INVALID_FIELD", { field: "material" }));
  await invalid.connector.sync();
  assert.deepEqual(invalid.operator.command(second.commandId).error, {
    code: "INVALID_FIELD",
    field: "material",
  });
  const unbound = createWorld(t);
  const third = await queued(unbound);
  unbound.failOnce("marketplace.apply:before", new MarketplaceError("INVALID_FIELD", { field: "title" }));
  await unbound.connector.sync();
  assert.deepEqual(
    unbound.operator.command(third.commandId).error,
    { code: "REJECTED", field: null },
    "A field that is not bound in the listing was reported: Cmssy refuses such a report and the command stays claimed.",
  );
});

test("one scan claims at most its budget and follows the pages", async (t) => {
  const world = createWorld(t);
  await world.ready();
  for (let i = 0; i < 55; i++) {
    const listingId = world.operator.createListing({ ...MUG, price: null });
    world.operator.queue(listingId, "PUBLISH", "publish-" + i);
  }
  assert.equal((await world.connector.sync()).commands.length, 20);
  const before = count(world, "openCommands");
  assert.equal((await world.connector.sync({ maxCommands: 100 })).commands.length, 35);
  assert.equal(count(world, "openCommands") - before, 1);
  assert.equal((await offers(world)).length, 55);

  const paged = createWorld(t);
  await paged.ready();
  for (let i = 0; i < 55; i++) {
    const listingId = paged.operator.createListing({ ...MUG, price: null });
    paged.operator.queue(listingId, "PUBLISH", "publish-" + i);
  }
  paged.failOnce("cmssy.claimCommand:before", Object.assign(new Error("busy"), { code: "CONFLICT" }));
  const start = count(paged, "openCommands");
  const summary = await paged.connector.sync({ maxCommands: 56 });
  assert.deepEqual(
    [summary.commands.filter((c) => c.state === "DONE").length, count(paged, "openCommands") - start],
    [54, 2],
    "The scan stopped at the first page of open commands.",
  );
});

test("stops on a repeated cursor and after ten pages", async (t) => {
  const world = createWorld(t);
  await world.ready();
  let calls = 0;
  world.cmssy.listings.openCommands = async () => ({ items: [], nextCursor: "same" });
  await assert.rejects(world.connector.sync(), /repeated a page cursor/);
  world.cmssy.listings.openCommands = async () => ({ items: [], nextCursor: String(++calls) });
  await world.connector.sync();
  assert.equal(calls, 10);
});

test("scopes every journal key to the workspace and the account and keeps the token out", async (t) => {
  const stranger = createWorld(t, { accountId: "e".repeat(24) });
  await assert.rejects(stranger.connector.sync(), { code: "FORBIDDEN" });
  assert.deepEqual(
    stranger.journal.entries(),
    [],
    "A connector configured for another account wrote state before Cmssy refused it.",
  );

  const world = createWorld(t);
  const { commandId } = await queued(world);
  const summary = await world.connector.sync();
  assert.deepEqual(
    world.journal.entries().map(([key]) => key),
    [`${WORKSPACE}/${ACCOUNT}/categories`, `${WORKSPACE}/${ACCOUNT}/command/${commandId}`],
  );
  const text = fs.readFileSync(join(world.dir, "journal.jsonl"), "utf8");
  const lease = /"leaseToken":"([^"]+)"/.exec(text)[1];
  assert.equal(text.includes(TOKEN), false);
  assert.equal(
    JSON.stringify([summary, world.entry(commandId)]).includes(lease),
    false,
    "The lease token left the journal: it is a credential for the claimed command.",
  );
});

test("the doctor only reads and tells unverifiable scopes from failed ones", async (t) => {
  const world = createWorld(t);
  const before = fs.readFileSync(join(world.dir, "journal.jsonl"), "utf8");
  const fresh = await world.connector.doctor();
  assert.deepEqual(
    fresh.checks.map((check) => [check.name, check.status]),
    [
      ["config", "PASS"],
      ["listings:read or listings:schema", "PASS"],
      ["contract versions", "WARN"],
      ["listings:commands", "PASS"],
      ["listings:schema", "PASS"],
      ["sales:import", "PASS"],
      ["listings:import", "UNVERIFIED"],
      ["catalog:content", "UNVERIFIED"],
      ["journal", "PASS"],
    ],
  );
  assert.equal(fresh.ok, true);
  assert.deepEqual(
    world.cmssy.calls,
    ["effectiveCapabilities", "openCommands", "schemaRequests", "sales.check"],
    "The doctor called something other than its four reads.",
  );
  assert.equal(fs.readFileSync(join(world.dir, "journal.jsonl"), "utf8"), before);
  assert.deepEqual(fs.readdirSync(world.dir).sort(), ["journal.jsonl", "journal.lock"]);

  await world.connector.sync();
  const announced = await world.connector.doctor();
  assert.deepEqual(announced.checks[2], {
    name: "contract versions",
    status: "PASS",
    detail: "listing 1, price 2, stock 3",
  });
});

test("the doctor fails on a refused read without printing the token", async (t) => {
  const world = createWorld(t, { accountId: "e".repeat(24) });
  world.cmssy.listings.openCommands = async () => {
    throw Object.assign(new Error("denied for " + TOKEN), { code: "FORBIDDEN" });
  };
  const { ok, checks } = await world.connector.doctor();
  assert.equal(ok, false);
  assert.deepEqual(
    checks.map((check) => check.status),
    ["PASS", "FAIL", "FAIL", "FAIL", "FAIL", "FAIL", "UNVERIFIED", "UNVERIFIED", "PASS"],
  );
  assert.equal(checks[3].detail, "FORBIDDEN denied for [redacted]");
  assert.equal(JSON.stringify(checks).includes(TOKEN), false);
});

async function importable(t) {
  const world = createWorld(t);
  await world.ready();
  for (const sku of ["L-1", "L-2", "L-3"])
    world.marketplace.seed({ ...MUG, sku, title: "Old " + sku, price: PLN(3000) });
  const sessionId = world.operator.startImport();
  return { world, sessionId, session: { id: sessionId, accountId: ACCOUNT, candidateId: world.config.integrationId } };
}

test("imports offers in two identical passes and resumes a lost page with the same page", async (t) => {
  const { world, sessionId, session } = await importable(t);
  world.failOnce("cmssy.submitImportPage:after");
  await assert.rejects(world.connector.importOffers({ session, pass: 1, pageSize: 2 }));
  assert.deepEqual(await world.connector.importOffers({ session, pass: 1, pageSize: 2 }), {
    pass: 1,
    pages: 2,
    offers: 3,
  });
  const review = world.operator.importSession(sessionId);
  assert.deepEqual(
    [review.phase, review.items.map((item) => [item.externalOfferId, item.sku, item.state, item.price])],
    [
      "REVIEW",
      [
        ["offer-1", "L-1", "ACTIVE", PLN(3000)],
        ["offer-2", "L-2", "ACTIVE", PLN(3000)],
        ["offer-3", "L-3", "ACTIVE", PLN(3000)],
      ],
    ],
  );
  await world.connector.importOffers({ session, pass: 1, pageSize: 2 });
  assert.equal(
    count(world, "submitImportPage"),
    3,
    "A finished pass sent its pages again: one lost answer costs one replay, a rerun costs none.",
  );
  world.operator.freezeImport(sessionId);
  await world.connector.importOffers({ session, pass: 2, pageSize: 2 });
  assert.equal(world.operator.importSession(sessionId).phase, "READY");
  assert.equal(count(world, "submitImportPage"), 5);
});

test("an offer that changed during an import stops it before a conflicting page is sent", async (t) => {
  const { world, sessionId, session } = await importable(t);
  world.failOnce("cmssy.submitImportPage:before");
  await assert.rejects(world.connector.importOffers({ session, pass: 1, pageSize: 2 }));
  await world.marketplace.apply("seller-edit", { type: "PRICE", offerId: "offer-1", price: PLN(3100) });
  await assert.rejects(
    world.connector.importOffers({ session, pass: 1, pageSize: 2 }),
    /changed during the import/,
  );
  assert.equal(count(world, "submitImportPage"), 1);
});

test("builds a sale document whose amounts add up", () => {
  const sale = { id: "sale-9", offerId: "offer-1", sku: "MUG-1", title: "Blue mug", quantity: 3, unitPrice: 4900, currency: "PLN", taxRate: 23, soldAt: "2026-01-05T10:00:00.000Z" };
  assert.deepEqual(saleDocument(sale, { marketplace: "demo-market", account: "seller-1", namespace: "demo-offers" }), {
    source: { marketplace: "demo-market", account: "seller-1" },
    saleId: "sale-9",
    soldAt: "2026-01-05T10:00:00.000Z",
    soldAtPrecision: "MILLISECOND",
    currency: "PLN",
    pricesIncludeTax: true,
    taxRounding: "PER_LINE",
    lines: [
      {
        id: "sale-9-1",
        name: "Blue mug",
        sku: "MUG-1",
        quantity: 3,
        unitPrice: 4900,
        discount: 0,
        total: 14700,
        tax: 2749,
        taxRate: 23,
        offer: { namespace: "demo-offers", externalOfferId: "offer-1" },
      },
    ],
    totals: { subtotal: 14700, discount: 0, shipping: 0, tax: 2749, total: 14700 },
  });
});

test("a historical sale goes to the offer that sold it, once, even after a lost answer", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const old = await world.published();
  world.operator.setOnHand("MUG-1", 12);
  await world.connector.observeStock({ listingId: old.listingId, externalOfferId: old.offerId });
  world.operator.queue(old.listingId, "UPDATE_STOCK", "stock-1");
  await world.connector.sync();
  const sale = world.marketplace.buy(old.offerId, 2);
  world.operator.queue(old.listingId, "END", "end-1");
  await world.connector.sync();
  const current = await world.published({ ...MUG, title: "Blue mug, new", price: PLN(5200) });
  assert.notEqual(current.offerId, old.offerId);

  world.failOnce("cmssy.sales.import:after");
  await assert.rejects(world.connector.importSale(sale.id), /connection reset/);
  const imported = await world.connector.importSale(sale.id);
  const again = await world.connector.importSale(sale.id);
  assert.deepEqual(
    [imported.status, imported.offers, again.orderId === imported.orderId],
    ["IMPORTED", ["MATCHED"], true],
  );
  assert.deepEqual(
    [count(world, "sales.import"), count(world, "sales.result"), world.operator.onHand("MUG-1")],
    [1, 1, 10],
    "The sale was sent twice or its stock was drawn twice: after a lost answer the result must be read, not the import repeated.",
  );
  const stored = await world.cmssy.sales.result({
    source: { marketplace: "demo-market", account: "seller-1" },
    saleId: sale.id,
  });
  assert.equal(
    stored.lines[0].offerSource.listingId,
    old.listingId,
    "The sale was attributed by SKU to the live offer instead of by offer ID to the one that was live when it sold.",
  );
});

test("revoked access during restart prevents the first marketplace write", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.stopAt("connector.claimed");
  await assert.rejects(world.connector.sync(), /process stopped/);
  world.restart();
  world.failOnce("cmssy.command:before", Object.assign(new Error("revoked"), { code: "FORBIDDEN" }));
  const summary = await world.connector.sync();
  assert.deepEqual(summary.needsOperator, [commandId]);
  assert.deepEqual(await offers(world), []);
});

test("refreshes categories before expiry and surfaces schema conflicts", async (t) => {
  const world = createWorld(t);
  await world.connector.sync();
  tick(world, 43201);
  assert.equal((await world.connector.sync()).categories, true);
  world.operator.requestSchema("mugs");
  world.cmssy.listings.reportSchema = async () => ({ conflict: true });
  await assert.rejects(world.connector.sync(), /Conflicting schema/);
});

test("a sale awaiting mapping cannot authorize a stock increase", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 10);
  const input = { listingId, externalOfferId: offerId };
  await world.connector.observeStock(input);
  world.operator.queue(listingId, "UPDATE_STOCK", "give-stock");
  await world.connector.sync();
  const sale = world.marketplace.buy(offerId, 1);
  const pending = { status: "NEEDS_MAPPING", orderId: null, blocked: true, lines: [] };
  world.cmssy.sales.import = async () => pending;
  await world.connector.importSale(sale.id);
  assert.equal((await world.connector.observeStock(input)).reconciled, false);
  world.cmssy.sales.result = async () => ({ ...pending, status: "IMPORTED", orderId: "order" });
  await world.connector.importSale(sale.id);
  assert.equal((await world.connector.observeStock(input)).reconciled, false);
  world.cmssy.sales.result = async () => ({ ...pending, status: "IMPORTED", blocked: false, orderId: "order" });
  await world.connector.importSale(sale.id);
  assert.equal((await world.connector.observeStock(input)).reconciled, true);
});

test("refuses imports for another assigned seller before the sale write", async (t) => {
  const world = createWorld(t);
  world.marketplace.sale = async () => ({ id: "s1", quantity: 1, unitPrice: 1, taxRate: 0 });
  world.cmssy.sales.check = async () => ({ accountId: "e".repeat(24) });
  await assert.rejects(world.connector.importSale("s1"), /CMSSY_ACCOUNT_ID/);
  assert.equal(count(world, "sales.import"), 0);
});

test("import rejects a session handed off for another account or candidate", async (t) => {
  const { world, sessionId } = await importable(t);
  const grant = { id: sessionId, accountId: ACCOUNT, candidateId: world.config.integrationId };
  for (const field of ["accountId", "candidateId"]) {
    const session = { ...grant, [field]: "e".repeat(24) };
    await assert.rejects(world.connector.importOffers({ session, pass: 1 }), /session does not match/);
  }
  assert.equal(count(world, "submitImportPage"), 0);
});

test("an outstanding sale on an ended offer blocks replenishment on its replacement", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const first = await world.published();
  world.operator.setOnHand("MUG-1", 12);
  await world.connector.observeStock({ listingId: first.listingId, externalOfferId: first.offerId });
  world.operator.queue(first.listingId, "UPDATE_STOCK", "fill");
  await world.connector.sync();
  world.marketplace.buy(first.offerId, 3);
  world.operator.queue(first.listingId, "END", "retire");
  await world.connector.sync();
  const second = await world.published();
  const read = await world.connector.observeStock({ listingId: second.listingId, externalOfferId: second.offerId });
  assert.equal(read.reconciled, false);
});

test("refused claims cannot consume the whole budget on every scan", async (t) => {
  const world = createWorld(t);
  const a = await queued(world);
  const b = world.operator.queue(world.operator.createListing({ ...MUG, price: null }), "PUBLISH", "second");
  const claim = world.cmssy.listings.claimCommand;
  world.cmssy.listings.claimCommand = (input) => {
    if (input.commandId === a.commandId) throw Object.assign(new Error("denied"), { code: "FORBIDDEN" });
    return claim(input);
  };
  await world.connector.sync({ maxCommands: 1 });
  await world.connector.sync({ maxCommands: 1 });
  assert.equal(world.operator.command(b.commandId).status, "SUCCEEDED");
});

test("an empty report receipt cannot settle an applied command", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  const report = world.cmssy.listings.reportCommand;
  world.cmssy.listings.reportCommand = async () => undefined;
  await assert.rejects(world.connector.sync(), /command receipt/);
  assert.equal(world.entry(commandId).state, "REPORTING");
  world.cmssy.listings.reportCommand = report;
  await world.connector.sync();
  assert.equal(world.operator.command(commandId).status, "SUCCEEDED");
  assert.equal((await offers(world)).length, 1);
});

test("cannot queue work against a binding about to end", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId } = await world.published();
  world.operator.queue(listingId, "END", "end");
  assert.throws(() => world.operator.queue(listingId, "PUBLISH", "replace"), { code: "CONFLICT" });
});

test("stock is reserved for the sum of all lines of a SKU", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 3);
  const document = saleDocument({
    id: "pair", sku: "MUG-1", title: MUG.title, offerId, quantity: 2, taxRate: 0,
    unitPrice: 10, currency: "PLN", soldAt: world.clock().toISOString(),
  }, world.marketplace.identity());
  document.lines.push({ ...document.lines[0], id: "second" });
  document.totals.subtotal = document.totals.total = 40;
  const result = await world.cmssy.sales.import({ document, stock: { mode: "LOCAL" } });
  assert.equal(result.orderId, null);
  assert.equal(world.operator.onHand("MUG-1"), 3);
});

test("a refused claim gets a turn even with a steady stream of new work", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.failOnce("cmssy.claimCommand:before", Object.assign(new Error("busy"), { code: "CONFLICT" }));
  await world.connector.sync();
  for (let n = 0; n < 2; n++) {
    world.operator.queue(world.operator.createListing({ ...MUG, price: null }), "PUBLISH", "extra-" + n);
    await world.connector.sync({ maxCommands: 1 });
  }
  assert.equal(world.operator.command(commandId).status, "SUCCEEDED");
});

test("the operator can settle UNKNOWN before a lost report response is retried", async (t) => {
  const world = createWorld(t);
  const { commandId } = await queued(world);
  world.failOnce("marketplace.apply:before");
  world.failOnce("cmssy.reportCommand:after");
  await assert.rejects(world.connector.sync(), /connection reset/);
  const receipt = world.operator.command(commandId);
  assert.equal(receipt.status, "UNKNOWN");
  world.restart();
  world.cmssy.listings.reportCommand = async () => ({ ...receipt, status: "REJECTED" });
  const result = await world.connector.sync();
  assert.equal(result.commands[0].outcome, "REJECTED");
  assert.deepEqual(result.needsOperator, []);
  assert.deepEqual(await offers(world), []);
});

test("rejects excess import pages before submitting any part", async (t) => {
  const { world, session } = await importable(t);
  world.marketplace.offers = async () => ({
    items: Array.from({ length: 501 }, (_, i) => ({ id: String(i), state: "ACTIVE" })),
    next: null,
  });
  world.failOnce("cmssy.submitImportPage:before");
  await assert.rejects(world.connector.importOffers({ session, pass: 1, pageSize: 1 }), /500 pages/);
  assert.equal(count(world, "submitImportPage"), 0);
});

test("the scan never saves a cursor past work it could not afford", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const first = world.operator.queue(world.operator.createListing(MUG), "PUBLISH", "head");
  const second = world.operator.queue(world.operator.createListing(MUG), "PUBLISH", "next");
  const afters = [];
  world.cmssy.listings.openCommands = async ({ after }) => {
    afters.push(after);
    const items = after ? [] : [first, second].map((c) => world.operator.command(c.commandId));
    return { items, nextCursor: String(Number(after ?? 0) + 1) };
  };
  await world.connector.sync({ maxCommands: 1 });
  await world.connector.sync({ maxCommands: 1 });
  assert.equal(world.operator.command(second.commandId).status, "SUCCEEDED");
  assert.deepEqual(afters, [undefined, undefined]);
});

test("the operator cannot enqueue an end without an offer or publish twice", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const id = world.operator.createListing(MUG);
  assert.throws(() => world.operator.queue(id, "END", "premature"), { code: "CONFLICT" });
  const queued = world.operator.queue(id, "PUBLISH", "first");
  await world.connector.sync();
  assert.equal(world.operator.queue(id, "PUBLISH", "first").commandId, queued.commandId);
  assert.throws(() => world.operator.queue(id, "PUBLISH", "duplicate"), { code: "CONFLICT" });
  assert.equal((await offers(world)).length, 1);
});

test("the demo resets quantity evidence when a binding ends", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.setOnHand("MUG-1", 5);
  await world.connector.observeStock({ listingId, externalOfferId: offerId });
  world.operator.queue(listingId, "END", "retire");
  await world.connector.sync();
  world.operator.queue(listingId, "PUBLISH", "replace");
  await world.connector.sync();
  assert.throws(() => world.operator.queue(listingId, "UPDATE_STOCK", "fill"), { code: "UNAVAILABLE" });
});

test("write and recovery share one deadline, and only a matching operator decision clears UNKNOWN", async (t) => {
  const w = createWorld(t);
  const { commandId } = await queued(w);
  const deadlines = [];
  w.marketplace.apply = async (_key, _action, options) => {
    deadlines.push(options?.deadlineMs);
    throw Error("lost");
  };
  w.marketplace.result = async (_key, options) => {
    deadlines.push(options?.deadlineMs);
    return null;
  };
  await w.connector.sync();
  const remote = w.operator.command(commandId);
  assert.equal(remote.status, "UNKNOWN");
  assert.equal(deadlines.length, 2);
  assert.ok(deadlines[0] > w.clock().getTime());
  assert.equal(deadlines[0], deadlines[1]);
  assert.equal(await w.connector.refreshDecision(commandId), "UNKNOWN");
  w.cmssy.listings.command = async () => ({ ...remote, status: "REJECTED", accountId: "foreign" });
  await assert.rejects(w.connector.refreshDecision(commandId), /different command/);
  assert.equal(w.entry(commandId).state, "UNKNOWN");
  w.cmssy.listings.command = async () => ({ ...remote, status: "REJECTED" });
  assert.equal(await w.connector.refreshDecision(commandId), "REJECTED");
  assert.deepEqual((await w.connector.sync()).needsOperator, []);
  assert.equal(deadlines.length, 2);
});

test("mapped documents cannot substitute another checkout, seller or namespace", async (t) => {
  const w = createWorld(t);
  const identity = w.marketplace.identity();
  const sale = { id: "s1", offerId: "123", quantity: 2, unitPrice: 1200, currency: "PLN", taxRate: 23 };
  w.marketplace.sale = async () => sale;
  const valid = saleDocument(sale, identity);
  for (const change of [{ saleId: "s2" }, { source: { ...valid.source, account: "other" } },
    { lines: [{ ...valid.lines[0], offer: { namespace: "other", externalOfferId: "123" } }] }]) {
    w.marketplace.documentForSale = async () => ({ ...valid, ...change });
    await assert.rejects(w.connector.importSale("s1"), /identity/);
  }
  assert.equal(w.journal.entries().length, 0);
});

test("an unmatched mapped checkout keeps stock reconciliation pending until attribution", async (t) => {
  const w = createWorld(t);
  await w.ready();
  const { listingId, offerId } = await w.published();
  w.operator.setOnHand("MUG-1", 10);
  const input = { listingId, externalOfferId: offerId };
  await w.connector.observeStock(input);
  w.operator.queue(listingId, "UPDATE_STOCK", "give-stock");
  await w.connector.sync();
  const sale = w.marketplace.buy(offerId, 1);
  w.marketplace.documentForSale = async (item) => saleDocument(item, w.marketplace.identity());
  const receipt = (status) => ({
    status: "IMPORTED", orderId: "order", blocked: false,
    lines: [{ offerSource: { status } }],
  });
  w.cmssy.sales.import = async () => receipt("UNMATCHED");
  await w.connector.importSale(sale.id);
  assert.equal((await w.connector.observeStock(input)).reconciled, false);
  w.cmssy.sales.result = async () => receipt("MATCHED");
  await w.connector.importSale(sale.id);
  assert.equal((await w.connector.observeStock(input)).reconciled, true);
});

test("an invalid creation timestamp cannot break a confirmed publication", async (t) => {
  const world = createWorld(t);
  const { listingId } = await queued(world);
  const offer = world.marketplace.offer;
  world.marketplace.offer = async (id) => ({ ...await offer(id), createdAt: 1798761600000 });
  const result = await world.connector.sync();
  assert.equal(result.commands[0].outcome, "SUCCEEDED");
  assert.equal(world.operator.listing(listingId).bindings.length, 1);
});

test("UPDATE_PRICE carries the last observation into the price action and rejects a malformed one", () => {
  const bound = { namespace: "demo-offers", externalOfferId: "offer-1" };
  const priced = (observed) =>
    plan(
      { operation: "UPDATE_PRICE", contractVersion: 2 },
      { ...bound, price: { ...PLN(5200), taxRate: 23, ...(observed !== undefined && { observed }) } },
      "demo-offers",
    );
  assert.deepEqual(
    priced(null),
    { action: { type: "PRICE", offerId: "offer-1", price: PLN(5200), observed: null } },
    "A null observation is the first explicit update of a manual price: it must reach the marketplace as an unguarded write, not a rejection.",
  );
  assert.deepEqual(
    priced({ amountMinor: 4900, currency: "PLN", observedAt: "2026-12-28T10:00:00.000Z" }),
    { action: { type: "PRICE", offerId: "offer-1", price: PLN(5200), observed: { amountMinor: 4900, currency: "PLN" } } },
    "The planner dropped or reshaped the observation, so the marketplace cannot tell a seller edit from the price Cmssy last saw.",
  );
  for (const malformed of [
    undefined,
    {},
    false,
    0,
    "4900 PLN",
    [4900, "PLN"],
    { amountMinor: 0, currency: "PLN" },
    { amountMinor: 49.5, currency: "PLN" },
    { amountMinor: "4900", currency: "PLN" },
    { amountMinor: 4900 },
    { amountMinor: 4900, currency: 985 },
    { amountMinor: 4900, currency: "" },
    { amountMinor: 4900, currency: "pln" },
  ])
    assert.deepEqual(
      priced(malformed),
      { reject: { outcome: "REJECTED", errorCode: "REJECTED" } },
      `Observation ${JSON.stringify(malformed)} was planned as a write. An unreadable observation disables the comparison, so the write would overwrite whatever the seller set.`,
    );
});

test("a price the seller changed is refused, not overwritten", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.edit(listingId, { price: PLN(5200) });
  for (const live of [PLN(5100), { amountMinor: 4900, currency: "EUR" }]) {
    await world.marketplace.apply("seller-" + live.currency, { type: "PRICE", offerId, price: live });
    const { commandId } = world.operator.queue(listingId, "UPDATE_PRICE", "price-" + live.currency);
    const { commands, needsOperator } = await world.connector.sync();
    assert.deepEqual(
      [commands, needsOperator],
      [[{ commandId, operation: "UPDATE_PRICE", state: "DONE", outcome: "REJECTED", reason: "PRICE_CONFLICT" }], []],
      `Cmssy last saw 4900 PLN, the marketplace shows ${live.amountMinor} ${live.currency}: the command must settle as a rejection naming the conflict.`,
    );
    assert.deepEqual(
      (await world.marketplace.offer(offerId)).price,
      live,
      "The seller's price was overwritten although it differs from the observation the command carried.",
    );
    assert.deepEqual(
      world.operator.command(commandId).error,
      { code: "REJECTED", field: null },
      "A price conflict maps to the plain REJECTED code of the report set, with no field.",
    );
  }
});

test("a price already at the target succeeds from the readback, whoever set it", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  await world.marketplace.apply("seller-edit", { type: "PRICE", offerId, price: PLN(5200) });
  world.operator.edit(listingId, { price: PLN(5200) });
  const { commandId } = world.operator.queue(listingId, "UPDATE_PRICE", "price-1");
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "UPDATE_PRICE", state: "DONE", outcome: "SUCCEEDED" },
  ]);
  const { price } = world.operator.listing(listingId);
  assert.deepEqual(
    [price.observed.amountMinor, price.observed.currency, price.conflict],
    [5200, "PLN", false],
    "The live price equals the target, so it is no conflict even though it differs from the 4900 Cmssy last saw.",
  );
});

test("a price write whose answer was lost is settled by its key, not judged again", async (t) => {
  const world = createWorld(t);
  await world.ready();
  const { listingId, offerId } = await world.published();
  world.operator.edit(listingId, { price: PLN(5200) });
  const { commandId } = world.operator.queue(listingId, "UPDATE_PRICE", "price-1");
  const result = world.marketplace.result;
  world.marketplace.result = async (key) => {
    await world.marketplace.apply("seller-edit", { type: "PRICE", offerId, price: PLN(5300) });
    return result(key);
  };
  world.failOnce("marketplace.apply:after");
  assert.deepEqual((await world.connector.sync()).commands, [
    { commandId, operation: "UPDATE_PRICE", state: "DONE", outcome: "SUCCEEDED" },
  ]);
  const { price } = world.operator.listing(listingId);
  assert.deepEqual(
    [price.observed.amountMinor, price.conflict],
    [5300, true],
    "The write landed before the seller moved the price. Recovery must report the applied write with the price read back, never a rejection from comparing again.",
  );
});
