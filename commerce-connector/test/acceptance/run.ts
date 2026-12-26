import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { pool, qualify } from "../../src/setup.js";
import { account, advance, code, jobs, now, shop, until, type Command, type Shop } from "./world.js";

const HOUR = 3_600_000;
const PAYMENT = "id kind status applied";
const money = (operationId: string, amount: number) => ({
  reference: { provider: "psp", account: "shop", operationId },
  amount,
  currency: "USD",
});
const collect = (s: Shop, orderId: string, payment: object) =>
  s.admin<{ order: { recordCollectedPayment: { status: string; applied: boolean } } }>(
    `mutation($orderId:ID!,$payment:PaymentOperationInput!){order{recordCollectedPayment(orderId:$orderId,payment:$payment){${PAYMENT}}}}`,
    { orderId, payment },
  );
const cancel = (s: Shop, id: string) =>
  s.admin("mutation($id:ID!){order{cancel(input:{orderId:$id}){id}}}", { id });
const ship = (s: Shop, orderId: string, itemId: string, quantity: number) =>
  s.admin(
    "mutation($input:CreateShipmentInput!){order{createShipment(input:$input){id}}}",
    { input: { orderId, items: [{ itemId, quantity }], trackingNumber: "T-1", status: "in_transit", idempotencyKey: randomUUID() } },
  );
const refund = (s: Shop, paid: string, payment: { reference: object }) =>
  s.admin(
    `mutation($capture:PaymentReferenceInput!,$payment:PaymentOperationInput!){order{requestRefund(capture:$capture,payment:$payment){${PAYMENT}}}}`,
    { capture: { provider: "psp", account: "shop", operationId: paid }, payment },
  );

const steps: [string, () => Promise<unknown>][] = [];
const step = (name: string, run: () => Promise<unknown>) => steps.push([name, run]);

const s = await shop(await account(), "First");
const other = await shop(await account(), "Second");
let app = s.boot();
const second = other.boot();
const free = () => app.erp.stock().free["MUG-1"];
// An operation that never existed is not on the open list either, so cmssy must
// also have said that it saved the result.
const settled = (orderId: string, action: Command["action"]) =>
  until(`${action} of ${orderId} to be recorded`, async () =>
    s.recorded(orderId, action).some(({ status }) => status === "SUCCEEDED") &&
    !(await s.operations(orderId)).some((c) => c.action === action.toUpperCase() && c.status !== "SUCCEEDED"));

step("sells nothing before the connector passed its test run", async () => {
  await Promise.all([app.service.start(), second.service.start()]);
  assert.equal(await code(s.order()), "CONFLICT");
  for (const [item, quantity] of [["TEST-2", 2], ["TEST-1", 1], ["MUG-1", 1]] as const) app.erp.count(item, quantity);
  // One hold of the test run expires after two minutes.
  let moved = false;
  await qualify(s.admin, { pair: "TEST-2", single: "TEST-1" }, async () => {
    await new Promise((done) => setTimeout(done, 1_000));
    if (!moved) await advance(3 * 60_000);
    moved = !moved;
    await jobs();
  });
  assert.equal((await pool(s.admin)).externalCheckout?.active, true);
});

step("maps an ERP item to a product and refuses a second meaning of the same item", async () => {
  const key = { externalType: "item", externalId: "MUG-1" };
  const target = { kind: "PRODUCT" as const, id: s.recordId };
  assert.equal(await code(s.cmssy.bind({ key, target })), "OK");
  assert.equal(await code(s.cmssy.bind({ key, target })), "OK");
  assert.equal(await code(s.cmssy.bind({ key, target: { kind: "PRODUCT", id: s.shirtId } })), "CONFLICT");
  assert.equal((await s.cmssy.resolve(key)).target?.id, s.recordId);
  await app.service.syncStock();
  await advance(1_000);
  await app.service.syncStock();
  const { owner, available } = await s.cmssy.stock({ recordId: s.recordId });
  assert.deepEqual([owner, available], ["EXTERNAL", 1]);
});

step("holds the size that was ordered, not the other one", async () => {
  assert.deepEqual(app.erp.stock().free["SHIRT-S"], undefined);
  app.erp.count("SHIRT-S", 1);
  app.erp.count("SHIRT-M", 1);
  for (const { itemId, target } of s.mappings.slice(1))
    assert.equal(
      await code(s.cmssy.bind({
        key: { externalType: "item", externalId: itemId },
        target: { kind: "VARIANT", id: target.recordId, variantId: target.variantId },
      })),
      "OK",
    );
  const medium = await s.order(1, { recordId: s.shirtId, variantSelections: { size: "m" } });
  await medium.is("HELD");
  const { free: shelf } = app.erp.stock();
  assert.deepEqual([shelf["SHIRT-S"], shelf["SHIRT-M"]], [1, 0]);
  await cancel(s, medium.id);
  await until("the size to be free", async () => app.erp.stock().free["SHIRT-M"] === 1);
});

step("sells the last unit once when the shop and a marketplace want it", async () => {
  const last = [{ itemId: "MUG-1", quantity: 1 }];
  const placed: Awaited<ReturnType<Shop["order"]>>[] = [];
  const outcome = async () => {
    const orders = await Promise.all([s.order(), s.order()]);
    placed.push(...orders);
    return (await Promise.all(orders.map((order) => order.is("HELD", "REJECTED")))).sort();
  };
  assert.deepEqual(await outcome(), ["HELD", "REJECTED"]);
  assert.equal(app.erp.sell(last), "REJECTED");
  assert.equal(free(), 0);
  app.erp.count("MUG-1", 1);
  const [answers, marketplace] = await Promise.all([outcome(), app.erp.sell(last)]);
  assert.equal(answers.filter((status) => status === "HELD").length + Number(marketplace === "SUCCEEDED"), 1);
  assert.equal(free(), 0);
  for (const { id, is } of placed) if ((await is("HELD", "REJECTED")) === "HELD") await cancel(s, id);
  await until("the canceled orders to give their units back", async () =>
    (await Promise.all(placed.map(({ id }) => s.operations(id)))).every((open) => open.length === 0));
  app.erp.count("MUG-1", 20);
});

step("sells the last unit once when cmssy saved both results and its answers were lost", async () => {
  app.erp.count("MUG-1", 1);
  s.faults.loseAnswers = true;
  const order = await s.order();
  const [{ id: itemId }] = (await order.look()).items as [{ id: string }];
  const reportAgain = async (action: Command["action"]) => {
    await until(`cmssy to save the ${action}`, async () => s.recorded(order.id, action).length > 0);
    assert.equal(app.service.pending(), 1);
    await app.service.stop();
    // stop drains outstanding reports. Only later answers prove recovery.
    const before = s.recorded(order.id, action).length;
    s.faults.loseAnswers = false;
    app = s.boot();
    await app.service.start();
    assert.ok(s.recorded(order.id, action).length > before, `the restart did not report the ${action} again`);
  };
  const sold = async () => {
    for (const action of ["reserve", "commit"] as const) {
      const saved = s.recorded(order.id, action);
      assert.ok(saved.length >= 2, `cmssy never saved the ${action} twice`);
      // A webhook may come twice and add a report, but never a key or a result.
      assert.deepEqual([...new Set(saved.map(({ status }) => status))], ["SUCCEEDED"]);
      assert.equal(new Set(saved.map(({ key }) => key)).size, 1);
    }
    // A hold would end now and give the unit back. A sale does not.
    await advance(HOUR);
    await jobs();
    assert.deepEqual([free(), app.service.pending()], [0, 0]);
    assert.deepEqual(await s.operations(order.id), []);
    assert.equal(app.erp.sell([{ itemId: "MUG-1", quantity: 1 }]), "REJECTED");
    assert.equal(await code(ship(s, order.id, itemId, 1)), "OK");
  };

  await reportAgain("reserve");
  await order.is("HELD");
  // The control: an order without a commit must not pass for a sold one.
  await assert.rejects(sold, /cmssy never saved the commit twice/);
  s.faults.loseAnswers = true;
  await collect(s, order.id, money(`pay-${order.id}`, order.total));
  await reportAgain("commit");
  await sold();
  app.erp.count("MUG-1", 20);
});

step("deducts once after a lost reserve report, a lost commit report and a restart", async () => {
  s.faults.loseReports = true;
  const order = await s.order(2);
  await until("the ERP to hold the units", async () => free() === 18);
  assert.notEqual((await order.look()).reservation?.status, "HELD");
  await app.service.stop();
  // The process died before it noted what to report. Only cmssy still knows.
  rmSync(s.path("outbox.json"));
  s.faults.loseReports = false;
  app = s.boot();
  await app.service.start();
  await order.is("HELD");

  s.faults.loseReports = true;
  await collect(s, order.id, money(`pay-${order.id}`, order.total));
  await until("the ERP to record the sale", async () => s.reports.length && app.service.pending() > 0);
  await app.service.stop();
  s.faults.loseReports = false;
  app = s.boot();
  await app.service.start();
  await settled(order.id, "commit");
  await app.service.recover();
  assert.equal(free(), 18);
});

step("neither ships nor refunds early, and returns a part once", async () => {
  const order = await s.order(2);
  await order.is("HELD");
  const [{ id: itemId }] = (await order.look()).items as [{ id: string }];
  const paid = `pay-${order.id}`;
  s.faults.loseReports = true;
  await collect(s, order.id, money(paid, order.total));
  assert.equal(await code(ship(s, order.id, itemId, 1)), "STOCK_NOT_CONFIRMED");
  assert.equal(await code(refund(s, paid, money(`early-${order.id}`, order.total))), "STOCK_NOT_TAKEN");
  s.faults.loseReports = false;
  await app.service.recover();
  await settled(order.id, "commit");
  await until("the shipment to be allowed", async () => (await code(ship(s, order.id, itemId, 2))) === "OK");
  assert.equal(free(), 16);

  const opened = await s.admin<{ order: { createReturn: { returns: { id: string }[] } } }>(
    "mutation($input:CreateReturnInput!){order{createReturn(input:$input){returns{id}}}}",
    { input: { orderId: order.id, idempotencyKey: "r-1", lines: [{ itemId, quantity: 1, reason: "other" }] } },
  );
  const returnId = opened.order.createReturn.returns[0]!.id;
  const receive = () =>
    s.admin("mutation($input:ReceiveReturnInput!){order{receiveReturn(input:$input){id}}}", {
      input: { orderId: order.id, returnId, lines: [{ itemId, receivedQuantity: 1, restockQuantity: 1 }] },
    });
  await receive();
  await until("the returned unit", async () => free() === 17);
  await code(receive());
  await app.service.recover();
  assert.equal(free(), 17);
});

step("gives the units back when the order was cancelled before the ERP answered", async () => {
  s.faults.loseReports = true;
  const order = await s.order(3);
  await until("the hold", async () => free() === 14);
  await cancel(s, order.id);
  s.faults.loseReports = false;
  await app.service.recover();
  await until("the release", async () => free() === 17);
});

step("does not take units twice for a payment after the deadline", async () => {
  const order = await s.order(1);
  await order.is("HELD");
  assert.equal((await order.look()).payment.allowed, true);
  await advance(HOUR);
  await jobs();
  assert.equal((await order.look()).payment.allowed, false);
  await until("the expired hold to be free", async () => free() === 17);
  await collect(s, order.id, money(`late-${order.id}`, order.total));
  await until("the units for the late payment", async () => {
    await jobs();
    await app.service.recover();
    return free() === 16;
  }, 40);
  await settled(order.id, "commit");
  assert.equal(free(), 16);
});

step("imports a marketplace sale once and sends no command for it", async () => {
  assert.equal(app.erp.sell([{ itemId: "MUG-1", quantity: 1 }]), "SUCCEEDED");
  const { epoch } = await pool(s.admin);
  const channel = await s.admin<{ salesChannel: { create: { id: string } } }>(
    'mutation{salesChannel{create(input:{name:"Market",key:"market"}){id}}}',
  );
  await s.admin(
    'mutation($to:SalesAccountAssignmentInput!){salesImport{createAccount(marketplace:"market",account:"seller-1",assignment:$to){id}}}',
    { to: { name: "Market", channelId: channel.salesChannel.create.id, integrationId: s.link.integrationId } },
  );
  const variables = {
    document: {
      source: { marketplace: "market", account: "seller-1" },
      saleId: "A-1",
      soldAt: new Date(now()).toISOString(),
      currency: "USD",
      pricesIncludeTax: true,
      taxRounding: "PER_LINE",
      lines: [{ id: "1", sku: "MUG-1", name: "Mug", quantity: 1, unitPrice: 1230, discount: 0, total: 1230, taxRate: 23, tax: 230 }],
      totals: { subtotal: 1230, discount: 0, shipping: 0, tax: 230, total: 1230 },
    },
    stock: { mode: "ERP", epoch, reference: "WZ/1" },
  };
  const send = () => s.cmssy.importSale(variables);
  const [first, again] = [await send(), await send()];
  assert.equal(first.status, "IMPORTED");
  assert.equal(again.orderId, first.orderId);
  assert.equal((await s.operations(first.orderId!)).length, 0);
  assert.equal(free(), 15);
});

step("rebuilds after 48 hours without the connector, and after a lost cursor", async () => {
  await until("the change feed", async () => (await code(app.copy.catchUp())) === "OK", 90);
  const before = Object.keys(app.copy.orders()).length;
  await app.service.stop();
  const missed = await s.order(1);
  await advance(48 * HOUR);
  await jobs();
  app = s.boot();
  await app.service.start();
  assert.equal((await missed.look()).reservation?.status, "EXPIRED");
  assert.equal(await app.copy.catchUp(), "CAUGHT_UP");
  const orders = app.copy.orders();
  assert.equal(Object.keys(orders).length, before + 1);
  assert.equal(orders[missed.id]?.id, missed.id);
  assert.equal(free(), 15);

  const { mirror } = await import("../../src/changes.js");
  const rebuilt = mirror(s.cmssy, s.path("rebuilt.json"));
  assert.equal(await rebuilt.catchUp(), "REBUILT");
  assert.deepEqual(rebuilt.orders(), orders);
});

step("does not leave a paid order waiting when its commit was lost for 48 hours", async () => {
  const order = await s.order(1);
  await order.is("HELD");
  await app.service.stop();
  await collect(s, order.id, money(`missed-${order.id}`, order.total));
  // No webhook comes back after this. Only the open commands still tell of it.
  await advance(48 * HOUR);
  await jobs();
  app = s.boot();
  await app.service.start();
  // The hold ended long ago, so the ERP refuses. The money is kept and a person decides.
  await until("the ERP to answer", async () => {
    await jobs();
    await app.service.recover();
    return (await s.operations(order.id)).length === 0;
  });
  const paid = async () =>
    (
      await s.admin<{ order: { get: { updatedAt: string; externalPayment: { needsRefund: boolean } } } }>(
        "query($id:ID!){order{get(id:$id){updatedAt externalPayment{needsRefund}}}}",
        { id: order.id },
      )
    ).order.get;
  const { updatedAt, externalPayment } = await paid();
  assert.deepEqual([externalPayment.needsRefund, free()], [true, 15]);
  await s.admin("mutation($id:ID!,$version:DateTime!){order{reserveAgain(orderId:$id,version:$version){id}}}", {
    id: order.id,
    version: updatedAt,
  });
  const [{ id: itemId }] = (await order.look()).items as [{ id: string }];
  await until("the shipment to be allowed", async () => (await code(ship(s, order.id, itemId, 1))) === "OK");
  assert.deepEqual([(await paid()).externalPayment.needsRefund, free()], [false, 14]);
});

step("keeps a second workspace apart", async () => {
  const order = await s.order(1);
  const command = await until("a command", async () => (await s.operations(order.id))[0]);
  assert.equal(
    await code(other.cmssy.report({ orderId: order.id, poolId: s.workspaceId, key: command.key, result: "REJECTED" })),
    "FORBIDDEN",
  );
  assert.equal((await other.operations(order.id)).length, 0);
  assert.equal((await other.cmssy.resolve({ externalType: "item", externalId: "MUG-1" })).target, null);
  assert.equal(await code(other.order()), "CONFLICT");
  await order.is("HELD");
});

step("rebuilds when cmssy no longer knows the cursor", async () => {
  const caughtUp = () =>
    until("the feed of the second shop", async () => {
      await jobs();
      return (await code(second.copy.catchUp())) === "OK";
    }, 90);
  await caughtUp();
  const cursor = second.copy.cursor();
  // The last reader left, so the feed of this workspace starts anew.
  await other.enable(false);
  await jobs();
  await other.enable(true);
  await caughtUp();
  assert.notEqual(second.copy.cursor(), cursor);
  assert.equal(await code(other.cmssy.changes(cursor!)), "REBUILT");
});

step("stops selling when the connector changed until it is tested again", async () => {
  await s.cmssy.announce({ version: "2.0.0", contract: 1 });
  assert.equal(await code(s.order()), "CONFLICT");
});

let failed = 0;
for (const [name, run] of steps) {
  const started = performance.now();
  try {
    // The store allows 20 order reads and 10 checkouts per address and minute.
    await advance(61_000);
    await run();
    console.log(`ok   ${name} (${Math.round(performance.now() - started)} ms)`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}\n     ${String(error instanceof Error ? error.stack : error).split("\n").slice(0, 6).join("\n     ")}`);
    break;
  }
}
console.log(failed ? "Stopped at the first failure." : `${steps.length} of ${steps.length} passed`);
process.exit(failed ? 1 : 0);
