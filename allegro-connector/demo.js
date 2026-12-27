import assert from "node:assert/strict";
import { connect } from "./src/connector.js";
import { config, mock, price, sample } from "./test/fixture.js";

// No network, secrets or disk state. Deliver one purchase twice.
const form = sample();
form.lineItems[0].quantity = 1;
form.lineItems[0].originalPrice = price("12.30");
form.delivery.cost = price("0.00");
form.summary.totalToPay = price("12.30");
form.payment = {
  type: "ONLINE",
  id: "p1",
  paidAmount: price("12.30"),
  finishedAt: "2026-12-26T12:01:00Z",
};
const events = ["1", "2"].map((id) => ({
  id,
  type: "READY_FOR_PROCESSING",
  order: { checkoutForm: { id: form.id } },
}));
const { api, refunds } = mock(form, events);
refunds[0].status = "IN_PROGRESS";
const orders = new Map(),
  payments = new Map(),
  reports = [];
let available = 10;
const cms = {
  import(document) {
    const { source, saleId, lines } = document;
    const key = JSON.stringify([source.marketplace, source.account, saleId]);
    if (!orders.has(key)) {
      available -= lines[0].quantity;
      orders.set(key, {
        account: source.account,
        saleId,
        orderId: "order-1",
        status: "IMPORTED",
        blocked: false,
      });
    }
    return orders.get(key);
  },
  details(id) {
    return {
      id,
      state: "open",
      currency: "PLN",
      total: 1230,
      paymentStatus: payments.size ? "paid" : "unpaid",
    };
  },
  recordPayment(input) {
    if (payments.has(input.reference))
      assert.deepEqual(input, payments.get(input.reference));
    payments.set(input.reference, input);
    return { id: input.orderId, paymentStatus: "paid" };
  },
  reportSync(report) {
    reports.push(report);
  },
};
const connector = await connect(api, cms, new Map(), {
  ...config,
  CMSSY_SYNC_REPORTS: "on",
});
const page = await connector.sync();
assert.deepEqual(
  page.records.map((row) => row.payment),
  ["PAID", "PAID"],
);
assert.equal(orders.size, 1);
assert.equal(payments.size, 1);
assert.equal(available, 9);
assert.deepEqual(reports, [
  { area: "ORDERS", result: "SUCCESS", count: 2 },
  { area: "REFUNDS", result: "PENDING", count: 1 },
]);
console.log(
  "Offline | 2 events | %d order | %d payment | stock 10 -> %d",
  orders.size,
  payments.size,
  available,
);
for (const { area, result, count } of reports) console.log(area, result, count);
