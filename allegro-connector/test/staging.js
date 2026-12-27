import assert from "node:assert/strict";
import { sample, mock, config } from "./fixture.js";
import { connect } from "../src/connector.js";
import { stagingFixture } from "../src/api.js";

export async function staging(token) {
  const f = sample();
  f.id = crypto.randomUUID();
  f.lineItems[0].id = crypto.randomUUID();
  const { api } = mock(f);
  assert.equal(
    (await api("/payments/refunds?order.id=" + f.id + "&limit=100&offset=0"))
      .refunds[0].order.id,
    f.id,
  );
  const cms = stagingFixture(token),
    store = new Map();
  const app = await connect(api, cms, store, config);
  const check = await app.order(f.id);
  console.log("preflight", check.status);
  const a = await app.order(f.id, true);
  assert.equal(a.status, "IMPORTED");
  assert.ok(a.orderId);
  assert.equal(a.blocked, false);
  const b = await app.order(f.id, true);
  assert.equal(b.orderId, a.orderId);
  console.log("import + replay OK");
  const line = f.lineItems[0].id;
  const plan = await app.stock(f.id, line, true);
  assert.equal(plan.available, 48);
  assert.equal(plan.verified, true);
  console.log("staging stock 50 -> 48, mock offer 60 -> 48");
  assert.equal((await app.refunds(f.id))[0].amountPLNMinor, 1230);
  f.status = "CANCELLED";
  assert.equal((await app.order(f.id, true)).status, "CANCELED");
  assert.equal((await app.order(f.id, true)).status, "CANCELED");
  const level = await cms.stock({ recordId: a.lines[0].recordId });
  assert.equal(level.available, 50);
  console.log("cancel + retry OK, staging stock 48 -> 50");
}
if (process.argv[1]?.endsWith("/test/staging.js"))
  await staging(process.env.CMSSY_STAGING_TOKEN);
