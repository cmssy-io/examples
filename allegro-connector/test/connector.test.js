import test from "node:test";
import assert from "node:assert/strict";
import { sample, mock, config, price } from "./fixture.js";
import { sale, minor } from "../src/sale.js";
import { connect } from "../src/connector.js";
import { seller, cmssy, stagingFixture } from "../src/api.js";

test("PLN discount, gross VAT and shipping reconcile exactly", () => {
  const d = sale(sample(), config.ALLEGRO_SELLER_ID, config);
  assert.deepEqual(d.totals, {
    subtotal: 3000,
    discount: 540,
    shipping: 123,
    tax: 483,
    total: 2583,
  });
  assert.equal(d.lines[0].sku, "QA-MUG");
  assert.equal(d.lines[0].tax, 460);
  assert.equal(d.source.marketplace, "allegro");
  assert.equal(minor(price("0.01")), 1);
});
test("refuse inconsistent totals, precision, missing VAT and unsupported extras", () => {
  const f = sample();
  assert.throws(() => minor(price("2.456")), /grosze/);
  assert.throws(() => minor({ currency: "EUR", amount: "1" }), /PLN/);
  assert.throws(() => sale(f, "a"), /VAT/);
  f.summary.totalToPay = price("25.84");
  assert.throws(() => sale(f, "a", config), /mismatch/);
  f.lineItems[0].deposit = { price: price("1.00") };
  assert.throws(() => sale(f, "a", config), /Unsupported/);
});
test("seller mismatch stops before reading an order", async () => {
  await assert.rejects(
    connect(mock(sample()).api, {}, new Map(), { ALLEGRO_SELLER_ID: "2" }),
    /Wrong seller/,
  );
});
test("failed import does not advance the failed event and replay uses same identity", async () => {
  const f = sample(),
    store = new Map(),
    sales = [];
  const events = ["BOUGHT", "READY_FOR_PROCESSING"].map((type, i) => ({
    type,
    id: String(i + 1),
    order: { checkoutForm: { id: f.id } },
  }));
  const { api } = mock(f, events);
  const cms = {
    import: async (d) => {
      sales.push(d);
      if (sales.length === 1) throw Error("response lost");
      return {
        saleId: d.saleId,
        account: d.source.account,
        status: "IMPORTED",
      };
    },
  };
  const app = await connect(api, cms, store, config);
  await assert.rejects(app.events(), /lost/);
  const key = config.ALLEGRO_SELLER_ID + "/cursor";
  assert.equal(store.get(key), "1");
  events.shift();
  await app.events();
  assert.equal(store.get(key), "2");
  assert.deepEqual(sales[1], sales[0]);
});
test("no change for unpaid orders, missing mapping flagged on cancellation", async () => {
  const f = sample(),
    store = new Map();
  const app = await connect(
    mock(f).api,
    { result: async () => ({ id: "s1", orderId: null }) },
    store,
    config,
  );
  f.status = "FILLED_IN";
  assert.equal((await app.order(f.id, true)).status, "WAITING");
  f.status = "CANCELLED";
  assert.equal(
    (await app.order(f.id, true)).status,
    "CANCELLED_BEFORE_MAPPING",
  );
  assert.equal(
    store.get(config.ALLEGRO_SELLER_ID + "/review/" + f.id).sale,
    "s1",
  );
});
test("refund reconciliation deduplicates entries and updates status", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f);
  const app = await connect(
    api,
    { result: async () => ({ orderId: "local" }) },
    store,
    config,
  );
  refunds[0].status = "IN_PROGRESS";
  await app.refunds(f.id);
  refunds[0].status = "SUCCESS";
  await app.refunds(f.id);
  assert.equal(store.size, 1);
  assert.deepEqual([...store.values()][0], {
    id: "r1",
    orderId: "local",
    saleId: f.id,
    status: "SUCCESS",
    amountPLNMinor: 1230,
    action: "COMPLETED",
  });
});
test("publish only verified decreases on fresh native inventory", async () => {
  const f = sample(),
    line = f.lineItems[0].id,
    { api, offer } = mock(f);
  const level = {
    recordId: "r",
    tracked: true,
    withdrawn: false,
    stale: false,
    owner: "NATIVE",
    available: 40,
  };
  const app = await connect(
    api,
    {
      result: async () => ({
        orderId: "o",
        lines: [{ recordId: "r", lineId: line, sku: "QA-MUG" }],
      }),
      product: async () => ({ id: "r", sku: "QA-MUG", hasVariants: false }),
      stock: async () => level,
    },
    new Map(),
    config,
  );
  await app.stock(f.id, line);
  assert.equal(offer.stock.available, 60);
  assert.equal((await app.stock(f.id, line, true)).verified, true);
  assert.equal(offer.stock.available, 40);
  level.available = 50;
  await assert.rejects(app.stock(f.id, line, true), /Increase/);
  level.stale = true;
  await assert.rejects(app.stock(f.id, line, true), /Unsafe/);
  offer.external.id = "other";
  await assert.rejects(app.stock(f.id, line, true), /SKU/);
  assert.equal(offer.stock.available, 40);
});
test("OAuth refresh stays on sandbox, GraphQL errors never expose raw payloads", async (t) => {
  const store = new Map([
    ["auth-test", { access: "old", refresh: "r", until: 1 }],
  ]);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.headers.authorization]);
    assert.equal(options.redirect, "error");
    if (url.endsWith("/token"))
      return Response.json({
        access_token: "fresh",
        refresh_token: "new",
        expires_in: 3600,
      });
    if (url.endsWith("/me")) return Response.json({ id: "42" });
    return Response.json({
      errors: [{ message: "sensitive", extensions: { code: "FORBIDDEN" } }],
    });
  });
  const api = seller(
    { ALLEGRO_CLIENT_ID: "test", ALLEGRO_CLIENT_SECRET: "fixture" },
    store,
  ).api;
  assert.equal((await api("/me")).id, "42");
  assert.equal(store.get("auth-test").refresh, "new");
  await assert.rejects(stagingFixture("fixture").result("42", "id"), {
    message: "Cmssy 200 FORBIDDEN",
  });
  assert.equal(
    calls[0][0],
    "https://allegro.pl.allegrosandbox.pl/auth/oauth/token",
  );
  assert.deepEqual(calls[1], [
    "https://api.allegro.pl.allegrosandbox.pl/me",
    "Bearer fresh",
  ]);
  assert.equal(calls[2][0], "https://api.cmssy.dev/graphql");
});
test("customer returns stay separate from payments and omit buyer data", async () => {
  const f = sample(),
    store = new Map();
  const api = async (path) => {
    if (path === "/me") return { id: config.ALLEGRO_SELLER_ID };
    assert.equal(
      path,
      "/order/customer-returns?orderId=" + f.id + "&limit=100&offset=0",
    );
    return {
      customerReturns: [
        {
          orderId: f.id,
          id: "return1",
          status: "CREATED",
          buyer: { login: "private" },
          items: [{ name: "mug", offerId: "4001", quantity: 1 }],
        },
      ],
    };
  };
  const app = await connect(
    api,
    { result: async () => ({ orderId: "local" }) },
    store,
    config,
  );
  await app.returns(f.id);
  await app.returns(f.id);
  assert.equal(store.size, 1);
  assert.deepEqual(store.get(config.ALLEGRO_SELLER_ID + "/return/return1"), {
    id: "return1",
    orderId: "local",
    saleId: f.id,
    status: "CREATED",
    items: [{ offerId: "4001", quantity: 1 }],
    action: "MANUAL_REVIEW",
  });
});
test("device grant posts the user-approved code, stores token and reads the seller", async (t) => {
  const store = new Map(),
    urls = [];
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    urls.push(url);
    if (url.endsWith("device?client_id=fixture"))
      return Response.json({
        interval: 1,
        device_code: "dev",
        verification_uri_complete:
          "https://allegro.pl.allegrosandbox.pl/skojarz-aplikacje?code=example",
        expires_in: 30,
      });
    if (url.endsWith("/token")) {
      assert.equal(options.body.get("device_code"), "dev");
      assert.equal(
        options.body.get("grant_type"),
        "urn:ietf:params:oauth:grant-type:device_code",
      );
      return Response.json({
        access_token: "access",
        refresh_token: "refresh",
        expires_in: 3600,
      });
    }
    assert.equal(options.headers.authorization, "Bearer access");
    return Response.json({ id: "123" });
  });
  const client = seller(
    { ALLEGRO_CLIENT_ID: "fixture", ALLEGRO_CLIENT_SECRET: "fixture" },
    store,
  );
  await client.login();
  assert.equal((await client.api("/me")).id, "123");
  assert.deepEqual(urls, [
    "https://allegro.pl.allegrosandbox.pl/auth/oauth/device?client_id=fixture",
    "https://allegro.pl.allegrosandbox.pl/auth/oauth/token",
    "https://api.allegro.pl.allegrosandbox.pl/me",
  ]);
});

function paymentCase() {
  const f = sample(),
    store = new Map(),
    calls = [];
  f.payment = {
    type: "ONLINE",
    id: "p-123",
    finishedAt: "2026-12-26T12:01:00Z",
    paidAmount: price("25.83"),
  };
  const receipt = {
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
    orderId: "cm1",
    status: "IMPORTED",
  };
  const cms = {
    details: async () => ({
      id: "cm1",
      state: "open",
      currency: "PLN",
      total: 2583,
      paymentStatus: "unpaid",
    }),
    import: async () => receipt,
    result: async () => receipt,
    recordPayment: async (input) => {
      calls.push(input);
      return { id: "cm1", paymentStatus: "paid" };
    },
  };
  const events = [
    {
      id: "1",
      type: "READY_FOR_PROCESSING",
      order: { checkoutForm: { id: f.id } },
    },
  ];
  return {
    f,
    cms,
    calls,
    store,
    app: connect(mock(f, events).api, cms, store, config),
  };
}
test("lost payment response retries the same reference before advancing cursor", async () => {
  const { app, cms, calls, store } = paymentCase(),
    c = await app;
  const record = cms.recordPayment;
  cms.recordPayment = async (input) => {
    await record(input);
    throw Error("lost payment");
  };
  await assert.rejects(c.events(), /lost payment/);
  assert.equal(store.has(config.ALLEGRO_SELLER_ID + "/cursor"), false);
  cms.recordPayment = record;
  await c.events();
  assert.equal(store.get(config.ALLEGRO_SELLER_ID + "/cursor"), "1");
  const expected = {
    orderId: "cm1",
    amount: 2583,
    reference: "allegro:123456789:p-123",
    provider: "allegro",
    paidAt: "2026-12-26T12:01:00.000Z",
  };
  assert.deepEqual(calls, [expected, expected]);
});
test("no fabricated settlement for COD, partial, missing date or unresolved sale", async () => {
  const { app, cms, calls, f } = paymentCase(),
    c = await app;
  for (const payment of [
    { type: "CASH_ON_DELIVERY" },
    { ...f.payment, paidAmount: price("10") },
    { ...f.payment, finishedAt: null },
  ]) {
    const old = f.payment;
    f.payment = payment;
    const receipt = await c.order(f.id, true);
    assert.equal(
      receipt.payment,
      payment.type === "ONLINE" ? "MANUAL_REVIEW" : "UNPAID",
    );
    f.payment = old;
  }
  cms.import = async () => ({
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
    orderId: null,
    status: "NEEDS_MAPPING",
  });
  assert.equal((await c.order(f.id, true)).payment, "WAITING_FOR_ORDER");
  assert.equal(calls.length, 0);
});
test("paid cancellation goes to review without canceling or fabricating a refund", async () => {
  const { app, f, cms, store } = paymentCase(),
    c = await app;
  f.status = "CANCELLED";
  cms.details = async () => ({ state: "open", paymentStatus: "paid" });
  assert.equal((await c.order(f.id, true)).status, "REFUND_REQUIRED");
  assert.equal(
    store.get(config.ALLEGRO_SELLER_ID + "/review/" + f.id).orderId,
    "cm1",
  );
});

test("return with null Sandbox status stays unknown and pending review", async () => {
  const f = sample();
  const api = async (path) =>
    path === "/me"
      ? { id: config.ALLEGRO_SELLER_ID }
      : {
          customerReturns: [
            {
              orderId: f.id,
              id: "r1",
              status: null,
              items: [{ offerId: "4001", quantity: 1 }],
            },
          ],
        };
  const app = await connect(
    api,
    { result: async () => ({ orderId: "cm1" }) },
    new Map(),
    config,
  );
  const [row] = await app.returns(f.id);
  assert.equal(row.status, "UNKNOWN");
  assert.equal(row.action, "MANUAL_REVIEW");
});
test("mismatched order totals cannot create a payment", async () => {
  const { app, f, cms, calls } = paymentCase();
  cms.details = async () => ({
    id: "cm1",
    state: "open",
    currency: "PLN",
    total: 2582,
    paymentStatus: "unpaid",
  });
  assert.equal((await (await app).order(f.id, true)).payment, "MANUAL_REVIEW");
  assert.deepEqual(calls, []);
});

function cancelCase() {
  const f = sample();
  f.status = "CANCELLED";
  const line = f.lineItems[0],
    store = new Map(),
    commands = new Map();
  let state = "open",
    available = 48,
    remote = 48,
    lost = false;
  const receipt = {
    orderId: "cm1",
    blocked: false,
    lines: [{ recordId: "r", quantity: 2, lineId: line.id, sku: "QA-MUG" }],
  };
  const cms = {
    result: async () => receipt,
    product: async () => ({ id: "r", sku: "QA-MUG", hasVariants: false }),
    stock: async () => ({
      recordId: "r",
      tracked: true,
      owner: "NATIVE",
      available,
    }),
    details: async () => ({ state, paymentStatus: "unpaid" }),
    state: async () => state,
    cancel: async () => {
      state = "canceled";
      available += 2;
    },
  };
  const api = async (path, body) => {
    if (path.startsWith("/sale/offer-quantity-change-commands/")) {
      if (body) {
        assert.deepEqual(body.modification, { changeType: "GAIN", value: 2 });
        assert.deepEqual(body.offerCriteria, [
          { type: "CONTAINS_OFFERS", offers: [{ id: "4001" }] },
        ]);
        if (!commands.has(path)) {
          commands.set(path, body);
          remote += body.modification.value;
        }
        if (lost) {
          lost = false;
          throw Error("lost reply");
        }
      }
      return {
        id: path.split("/").pop(),
        taskCount: { total: 1, success: 1, failed: 0 },
        completedAt: "2026-12-27T00:00:00Z",
      };
    }
    if (path === "/sale/product-offers/4001")
      return {
        id: "4001",
        external: { id: "QA-MUG" },
        stock: { available: remote },
      };
    return mock(f, [
      {
        id: "11",
        type: "BUYER_CANCELLED",
        order: { checkoutForm: { id: f.id } },
      },
    ]).api(path, body);
  };
  return {
    f,
    store,
    receipt,
    cms,
    commands,
    app: (extra) => connect(api, cms, store, { ...config, ...extra }),
    level: () => [available, remote],
    lose: () => (lost = true),
    setRemote: (x) => (remote = x),
  };
}
test("cancellation restores both stocks once after lost response and restart", async () => {
  const x = cancelCase();
  x.lose();
  await assert.rejects((await x.app()).events(), /lost reply/);
  assert.equal(x.store.get(config.ALLEGRO_SELLER_ID + "/cursor"), undefined);
  const app = await x.app();
  await app.events();
  x.setRemote(48);
  await app.events();
  assert.equal(x.commands.size, 1);
  assert.deepEqual(x.level(), [50, 48]);
  assert.equal(x.store.get(config.ALLEGRO_SELLER_ID + "/cursor"), "11");
});
test("cancellation never fills an unrelated gap or adds again after marketplace restock", async () => {
  for (const qty of [44, 50]) {
    const x = cancelCase();
    x.setRemote(qty);
    const app = await x.app();
    const result = await app.order(x.f.id, true);
    assert.equal(result.stockSync, qty === 44 ? "REVIEW" : "ALIGNED");
    assert.deepEqual(x.level(), [50, qty]);
    assert.equal(x.commands.size, 0);
  }
});
test("an inconsistent sale line allows cancellation but cannot increase the offer", async () => {
  const x = cancelCase();
  x.receipt.lines[0].quantity = 1;
  const res = await (await x.app()).order(x.f.id, true);
  assert.deepEqual(res, { status: "CANCELED", stockSync: "REVIEW" });
  assert.deepEqual(x.level(), [50, 48]);
  assert.equal(x.commands.size, 0);
});
test("unsupported variant does not strand a cancellation", async () => {
  const x = cancelCase();
  x.receipt.lines[0].variantId = "blue";
  assert.equal((await (await x.app()).order(x.f.id, true)).stockSync, "REVIEW");
  assert.deepEqual(x.level(), [50, 48]);
});
test("older canceled order without a preimage never adds units", async () => {
  const x = cancelCase();
  await x.cms.cancel();
  assert.deepEqual(await (await x.app()).order(x.f.id, true), {
    status: "CANCELED",
  });
  assert.deepEqual(x.level(), [50, 48]);
  assert.equal(x.commands.size, 0);
});
test("quantity commands recover duplicate PUT by reading the same command", async (t) => {
  const store = new Map([
    ["auth-test", { access: "test", until: Date.now() + 3600000 }],
  ]);
  const { api } = seller(
    { ALLEGRO_CLIENT_ID: "test", ALLEGRO_CLIENT_SECRET: "test" },
    store,
  );
  const path = "/sale/offer-quantity-change-commands/abc",
    calls = [];
  t.mock.method(globalThis, "fetch", async (url, { method }) => {
    assert.equal(url, "https://api.allegro.pl.allegrosandbox.pl" + path);
    calls.push(method);
    if (method === "PUT") return Response.json({}, { status: 409 });
    return calls.length === 1
      ? Response.json({}, { status: 404 })
      : Response.json({ id: "abc" });
  });
  assert.equal(await api(path), null);
  assert.deepEqual(
    await api(path, { modification: { changeType: "GAIN", value: 1 } }),
    { id: "abc" },
  );
  assert.deepEqual(calls, ["GET", "PUT", "GET"]);
});
test("polling observes a pending refund after restart without double reporting or writing money", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f);
  const create = () =>
    connect(api, { result: async () => ({ orderId: "cm1" }) }, store, config);
  refunds[0].status = "IN_PROGRESS";
  const app = await create();
  await app.refunds(f.id);
  const next = await create();
  refunds[0].status = "SUCCESS";
  assert.deepEqual(await next.refreshRefunds(), [
    { id: "r1", status: "SUCCESS", action: "COMPLETED" },
  ]);
  assert.deepEqual(await next.refreshRefunds(), []);
  assert.equal(
    store.get(config.ALLEGRO_SELLER_ID + "/refund/r1").status,
    "SUCCESS",
  );
});
test("refund polling never crosses workspaces", async () => {
  const f = sample(),
    store = new Map(),
    { api } = mock(f);
  store.set("other/" + config.ALLEGRO_SELLER_ID + "/refund/r1", {
    orderId: "foreign-order",
    id: "r1",
    saleId: f.id,
    status: "IN_PROGRESS",
  });
  const app = await connect(api, {}, store, {
    ...config,
    CMSSY_WORKSPACE: "org/shop",
  });
  assert.deepEqual(await app.refreshRefunds(), []);
});
test("sync discovers refunds only for locally imported orders and throttles refresh", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f),
    prefix = config.ALLEGRO_SELLER_ID + "/";
  store.set(prefix + "order/" + f.id, {
    orderId: "cm1",
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
  });
  let reads = 0;
  const app = await connect(
    async (path, ...args) => {
      if (path.startsWith("/payments/refunds?")) reads++;
      return api(path, ...args);
    },
    { result: async () => ({ orderId: "cm1" }) },
    store,
    config,
  );
  refunds[0].status = "WAITING";
  assert.equal((await app.sync()).refundChanges[0].status, "WAITING");
  await app.sync();
  assert.equal(reads, 1);
  refunds[0].status = "IN_PROGRESS";
  store.set(prefix + "sync", { refundsAt: 1 });
  assert.equal((await app.sync()).refundChanges[0].status, "IN_PROGRESS");
  assert.equal(store.get(prefix + "refund/r1").orderId, "cm1");
});
test("a failed second page never advances the refund clock or drops the retry", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f),
    prefix = config.ALLEGRO_SELLER_ID + "/";
  store.set(prefix + "order/" + f.id, {
    orderId: "cm1",
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
  });
  let retry = false;
  const app = await connect(
    async (path) => {
      if (path === "/payments/refunds?limit=100&offset=0")
        return {
          refunds: Array.from({ length: 100 }, (_, i) => ({
            id: "foreign" + i,
            order: { id: "other" },
          })),
        };
      if (path === "/payments/refunds?limit=100&offset=100") {
        if (!retry) throw Error("timeout");
        return { refunds };
      }
      return api(path);
    },
    {},
    store,
    config,
  );
  await assert.rejects(app.sync(), /timeout/);
  assert.equal(store.get(prefix + "sync").refundsAt, undefined);
  retry = true;
  assert.deepEqual((await app.sync()).refundChanges, [
    { id: "r1", status: "SUCCESS", action: "COMPLETED" },
  ]);
  assert.equal(store.get(prefix + "refund/foreign0"), undefined);
});
test("sync reports omit buyer and order data and a failed report never replays an order", async () => {
  const x = cancelCase(),
    seen = [];
  x.cms.reportSync = async (row) => {
    seen.push(row);
    throw Error("offline");
  };
  const app = await x.app({ CMSSY_SYNC_REPORTS: "on" });
  const page = await app.sync();
  assert.deepEqual(seen, [{ area: "ORDERS", result: "SUCCESS", count: 1 }]);
  assert.equal(page.reportFailed, true);
  assert.equal(x.store.get(config.ALLEGRO_SELLER_ID + "/cursor"), "11");
  assert.deepEqual(x.level(), [50, 50]);
});
test("a failed provider read reports only a code and still fails the sync", async () => {
  const seen = [],
    err = Error("remote failure");
  const app = await connect(
    async (path) => {
      if (path === "/me") return { id: config.ALLEGRO_SELLER_ID };
      throw err;
    },
    { reportSync: async (row) => seen.push(row) },
    new Map(),
    { ...config, CMSSY_SYNC_REPORTS: "on" },
  );
  await assert.rejects(app.sync(), err);
  assert.deepEqual(seen, [{ area: "ORDERS", result: "FAILED", count: 0 }]);
});

test("refund reports migrate old reviews, retry and prioritise unresolved outcomes across restarts", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f);
  const prefix = config.ALLEGRO_SELLER_ID + "/";
  const seen = [];
  const run = async () => {
    const state = store.get(prefix + "sync") ?? {};
    store.set(prefix + "sync", { ...state, refundsAt: 1 });
    const app = await connect(
      api,
      {
        reportSync: async (row) => {
          seen.push(row);
          if (seen.length === 1) throw Error("offline");
        },
      },
      store,
      { ...config, CMSSY_SYNC_REPORTS: "on" },
    );
    return app.sync();
  };
  refunds[0].status = "IN_PROGRESS";
  store.set(prefix + "refund/r1", {
    id: "r1",
    saleId: f.id,
    orderId: "cm1",
    status: "IN_PROGRESS",
    amountPLNMinor: 1230,
    action: "MANUAL_REVIEW",
  });
  assert.equal((await run()).reportFailed, true);
  await run();
  await run();
  assert.deepEqual(
    seen,
    Array(2).fill({ area: "REFUNDS", result: "PENDING", count: 1 }),
  );
  assert.equal(store.get(prefix + "refund/r1").action, "WAIT");
  store.set(prefix + "order/" + f.id, {
    orderId: "cm1",
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
  });
  refunds.push({ ...refunds[0], id: "r2", status: "SUCCESS" });
  for (const [status, result] of [
    ["WAITING", "PENDING"],
    ["PARTIAL", "REVIEW"],
    ["CANCELED", "REVIEW"],
    ["UNKNOWN", "REVIEW"],
    ["SUCCESS", "SUCCESS"],
  ]) {
    refunds[0].status = status;
    const before = seen.length;
    await run();
    assert.equal(seen.length, before + 1);
    assert.deepEqual(seen.at(-1), { area: "REFUNDS", result, count: 2 });
  }
});

test("missing legacy refunds prevent success and ambiguous writes never suppress recovery", async () => {
  const f = sample(),
    store = new Map(),
    { api, refunds } = mock(f),
    prefix = config.ALLEGRO_SELLER_ID + "/",
    seen = [];
  store.set(prefix + "order/" + f.id, {
    orderId: "cm1",
    account: config.ALLEGRO_SELLER_ID,
    saleId: f.id,
  });
  const pending = { ...refunds[0], id: "missing", status: "WAITING" };
  store.set(prefix + "refund/missing", {
    id: "missing",
    status: "WAITING",
    orderId: "cm1",
    saleId: f.id,
    action: "MANUAL_REVIEW",
  });
  const app = await connect(
    api,
    {
      reportSync: async (row) => {
        seen.push(row.result);
        if (seen.length === 3) throw Error("lost");
      },
    },
    store,
    { ...config, CMSSY_SYNC_REPORTS: "on" },
  );
  const run = () => {
    store.set(prefix + "sync", { ...store.get(prefix + "sync"), refundsAt: 1 });
    return app.sync();
  };
  await run();
  refunds.push(pending);
  await run();
  refunds.pop();
  assert.equal((await run()).reportFailed, true);
  refunds.push(pending);
  await run();
  assert.deepEqual(seen, ["REVIEW", "PENDING", "REVIEW", "PENDING"]);
});

test("hosted sandbox requires a matching integration key, pins the workspace and gates writes", async (t) => {
  const id = "a".repeat(24),
    key = "ci_" + id + "_" + "b".repeat(24) + "_" + "c".repeat(43);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.headers["x-workspace-id"], options.redirect]);
    return Response.json({
      data: {
        integration: { reportSync: true },
        salesImport: { check: { imported: false, status: "READY" } },
      },
    });
  });
  assert.throws(() => cmssy(key, {}), /CMSSY_WORKSPACE_ID/);
  assert.throws(
    () => cmssy("cs_fake", { CMSSY_WORKSPACE_ID: id }),
    /integration key/,
  );
  assert.throws(
    () => cmssy(key, { CMSSY_WORKSPACE_ID: "c".repeat(24) }),
    /workspace mismatch/,
  );
  const read = cmssy(key, { CMSSY_WORKSPACE_ID: id });
  assert.equal(read.integrationId, "b".repeat(24));
  await assert.rejects(read.import({}), /CMSSY_ALLOW_WRITES/);
  assert.equal(calls.length, 0);
  assert.equal((await read.check({})).status, "READY");
  const write = cmssy(key, {
    CMSSY_WORKSPACE_ID: id,
    CMSSY_ALLOW_WRITES: "on",
  });
  await write.reportSync({ area: "ORDERS", count: 1, result: "SUCCESS" });
  assert.deepEqual(
    calls,
    Array(2).fill(["https://api.cmssy.io/graphql", id, "error"]),
  );
});

test("pre-workspace payment is flagged without blocking subsequent events", async (t) => {
  const { app, cms, store } = paymentCase();
  const client = cmssy(
    "ci_" + "a".repeat(24) + "_" + "b".repeat(24) + "_" + "x".repeat(43),
    { CMSSY_WORKSPACE_ID: "a".repeat(24), CMSSY_ALLOW_WRITES: "on" },
  );
  let message = "paidAt cannot be earlier than the workspace's creation";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      errors: [
        {
          path: ["order", "recordPayment"],
          extensions: { code: "BAD_USER_INPUT" },
          message,
        },
      ],
    }),
  );
  cms.recordPayment = client.recordPayment;
  const c = await app;
  const page = await c.events();
  assert.equal(page.records[0].payment, "MANUAL_REVIEW");
  assert.equal(store.get(config.ALLEGRO_SELLER_ID + "/cursor"), "1");
  message = "other validation error";
  await assert.rejects(c.order(sample().id, true), /BAD_USER_INPUT/);
});

function inventoryCase(t) {
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const f = sample(),
    svc = mock(f),
    store = new Map(),
    commands = [],
    reports = [],
    forms = [f];
  svc.offer.publication = { status: "ACTIVE" };
  store.set("hosted/test/123456789/cursor", "91");
  const link = { recordId: "a".repeat(24), sku: "QA-MUG", offerId: "4001" };
  const settings = {
    ...config,
    CMSSY_WORKSPACE: "hosted/test",
    CMSSY_SYNC_REPORTS: "on",
    CMSSY_ALLOW_WRITES: "on",
    CMSSY_STOCK_LINKS: JSON.stringify([link]),
  };
  const cms = {
    product: async () => ({
      id: link.recordId,
      sku: "QA-MUG",
      hasVariants: false,
    }),
    stock: async () => ({
      recordId: link.recordId,
      owner: "NATIVE",
      tracked: true,
      available: 50,
    }),
    result: async (account, saleId) => ({
      account,
      saleId,
      orderId: "cm1",
      status: "IMPORTED",
      blocked: false,
      lines: [
        {
          recordId: link.recordId,
          lineId: f.lineItems[0].id,
          quantity: 2,
          sku: "QA-MUG",
        },
      ],
    }),
    reportSync: async (r) => reports.push(r),
  };
  let saved,
    lost = false;
  const race = { calls: 0, extra: 0, offsets: [] };
  async function api(path, body) {
    if (
      path.startsWith("/order/events?") &&
      race.newEvent &&
      ++race.calls === 2
    )
      return { events: [{ id: "92" }] };
    if (path.startsWith("/order/checkout-forms?")) {
      const offset = Number(
        new URL(path, "https://example.org").searchParams.get("offset"),
      );
      race.offsets.push(offset);
      const slice = forms.slice(offset, offset + 100);
      return {
        checkoutForms: slice,
        totalCount: forms.length + race.extra,
        count: slice.length,
      };
    }
    if (path === "/sale/product-offers/4001" && body) {
      commands.push(body);
      svc.offer.stock = body.stock;
      if (body.stock.available === 0)
        svc.offer.publication = { status: "ENDED", endedBy: "EMPTY_STOCK" };
      if (lost) throw Error("lost command response");
      return svc.offer;
    }
    if (path.startsWith("/sale/offer-publication-commands/")) {
      if (!body) return saved;
      commands.push(body.publication);
      svc.offer.publication.status = "ACTIVE";
      saved = {
        id: path.split("/").pop(),
        completedAt: "now",
        taskCount: { total: 1, success: 1, failed: 0 },
      };
      return saved;
    }
    if (path.startsWith("/sale/offer-quantity-change-commands/")) {
      if (!body) return saved;
      commands.push(body.modification);
      saved = await svc.api(path, body);
      if (lost) throw Error("lost command response");
      return saved;
    }
    return svc.api(path, body);
  }
  return {
    settings,
    race,
    cms,
    forms,
    commands,
    reports,
    offer: svc.offer,
    lose: () => (lost = true),
    run: async (ms = 60000) => {
      now += ms;
      return (await (await connect(api, cms, store, settings)).sync())
        .inventory;
    },
  };
}
test("periodic inventory corrects both directions once across restarts", async (t) => {
  const x = inventoryCase(t);
  assert.equal((await x.run())[0].status, "PENDING");
  assert.equal(await x.run(59999), undefined);
  assert.equal(x.commands.length, 0);
  assert.equal((await x.run(1))[0].status, "UPDATED");
  assert.equal(x.offer.stock.available, 50);
  x.offer.stock.available = 48;
  await x.run();
  await x.run();
  await x.run();
  assert.equal(x.offer.stock.available, 50);
  assert.deepEqual(x.commands, [
    { changeType: "GAIN", value: -10 },
    { changeType: "GAIN", value: 2 },
  ]);
  assert.deepEqual(x.reports.at(-1), {
    area: "INVENTORY",
    result: "SUCCESS",
    count: 1,
  });
});
test("periodic inventory stops on unpaid checkouts, stale source and SKU drift", async (t) => {
  const x = inventoryCase(t);
  x.offer.stock.available = 47;
  await x.run();
  x.forms.push({ ...sample(), id: "new", status: "FILLED_IN" });
  assert.equal((await x.run())[0].status, "REVIEW");
  x.forms.pop();
  await x.run();
  x.offer.external.id = "other";
  assert.equal((await x.run())[0].status, "REVIEW");
  x.offer.external.id = "QA-MUG";
  await x.run();
  const stock = x.cms.stock;
  x.cms.stock = async () => ({ ...(await stock()), stale: true });
  assert.equal((await x.run())[0].status, "REVIEW");
  assert.equal(x.commands.length, 0);
});
test("periodic inventory recovers lost acknowledgement without a second change", async (t) => {
  const x = inventoryCase(t);
  await x.run();
  x.lose();
  await assert.rejects(x.run(), /lost command/);
  assert.equal((await x.run())[0].status, "UPDATED");
  await x.run();
  assert.equal(x.commands.length, 1);
  assert.equal(x.offer.stock.available, 50);
});
test("periodic inventory is opt-in and rejects conflicting links", async (t) => {
  const x = inventoryCase(t);
  const links = JSON.parse(x.settings.CMSSY_STOCK_LINKS);
  delete x.settings.CMSSY_STOCK_LINKS;
  await x.run();
  await x.run();
  assert.equal(x.commands.length, 0);
  x.settings.CMSSY_STOCK_LINKS = JSON.stringify([...links, ...links]);
  await assert.rejects(x.run(), /duplicate/i);
});

test("periodic inventory refuses truncated history and a sale during preflight", async (t) => {
  const x = inventoryCase(t);
  x.race.extra = 1;
  await x.run();
  assert.equal((await x.run())[0].status, "REVIEW");
  x.race.extra = 0;
  await x.run();
  x.race.newEvent = true;
  assert.equal((await x.run())[0].status, "REVIEW");
  assert.equal(x.commands.length, 0);
});
test("periodic inventory preserves read-only diagnostics when writes are disabled", async (t) => {
  const x = inventoryCase(t);
  x.settings.CMSSY_ALLOW_WRITES = "off";
  const app = await connect(mock(sample()).api, x.cms, new Map(), x.settings);
  assert.equal(
    (await app.stock(sample().id, sample().lineItems[0].id)).available,
    50,
  );
  await assert.rejects(app.sync(), /enabled writes/);
});

test("periodic inventory suppresses identical success reports and surfaces failure recovery", async (t) => {
  const x = inventoryCase(t);
  x.offer.stock.available = 50;
  await x.run();
  await x.run();
  assert.equal(x.reports.length, 1);
  const stock = x.cms.stock;
  x.cms.stock = async () => {
    throw Error("temporary outage");
  };
  await assert.rejects(x.run(), /temporary outage/);
  x.cms.stock = stock;
  await x.run();
  assert.deepEqual(
    x.reports.map((r) => r.result),
    ["SUCCESS", "FAILED", "SUCCESS"],
  );
});

test("stockout survives lost response and only reopens its own offer", async (t) => {
  const x = inventoryCase(t),
    stock = x.cms.stock;
  x.cms.stock = async () => ({ ...(await stock()), available: 0 });
  await x.run();
  x.lose();
  await assert.rejects(x.run(), /lost command/);
  await x.run();
  await x.run();
  assert.equal(x.offer.publication.status, "ENDED");
  assert.deepEqual(x.commands, [{ stock: { available: 0 } }]);
  x.cms.stock = stock;
  await x.run();
  await assert.rejects(x.run(), /lost command/);
  await x.run();
  await x.run();
  assert.equal(x.offer.stock.available, 50);
  assert.equal(x.offer.publication.status, "ACTIVE");
  assert.deepEqual(x.commands, [
    { stock: { available: 0 } },
    { stock: { available: 50 } },
    { action: "ACTIVATE" },
  ]);
  x.offer.publication.status = "ENDED";
  await x.run();
  await x.run();
  assert.equal(x.commands.length, 3);
});
test("stockout never resumes a listing stopped by the seller", async (t) => {
  const x = inventoryCase(t);
  x.offer.publication.status = "ENDED";
  x.offer.stock.available = 0;
  for (let i = 0; i < 3; i++) assert.equal((await x.run())[0].status, "REVIEW");
  assert.deepEqual(x.commands, []);
});
test("inventory reads subsequent checkout pages before adjusting", async (t) => {
  const x = inventoryCase(t);
  x.forms.push(
    ...Array.from({ length: 99 }, (_, i) => ({
      id: String(i),
      status: "CANCELLED",
    })),
    { ...sample(), id: "pending", status: "FILLED_IN" },
  );
  await x.run();
  await x.run();
  assert.deepEqual(x.race.offsets, [0, 100]);
  assert.equal(x.commands.length, 0);
  x.forms[100].status = "CANCELLED";
  await x.run();
  await x.run();
  assert.equal(x.offer.stock.available, 50);
});
test("catalog rotation persists across restarts without losing the last batch", async (t) => {
  const x = inventoryCase(t);
  const links = Array.from({ length: 125 }, (_, i) => ({
    offerId: String(i + 1),
    recordId: (i + 1).toString(16).padStart(24, "0"),
    sku: "SKU-" + i,
  }));
  x.settings.CMSSY_STOCK_LINKS = JSON.stringify(links);
  const seen = [];
  for (let i = 0; i < 13; i++)
    seen.push(...(await x.run(15000)).map((r) => r.offerId));
  assert.deepEqual(
    seen,
    links.map((l) => l.offerId),
  );
  assert.equal((await x.run(15000))[0].offerId, "1");
  assert.deepEqual(x.reports[0], {
    area: "INVENTORY",
    result: "REVIEW",
    count: 125,
  });
});

test("catalog processes 1000 valid offers in bounded batches even with one removed offer", async (t) => {
  let now = 1800000000000;
  t.mock.method(Date, "now", () => now);
  const links = Array.from({ length: 1000 }, (_, i) => ({
    offerId: String(i + 1),
    recordId: (i + 1).toString(16).padStart(24, "0"),
    sku: "SKU-" + i,
  }));
  const byRecord = new Map(links.map((l) => [l.recordId, l]));
  const store = new Map(),
    reports = [];
  const api = async (path) => {
    if (path === "/me") return { id: config.ALLEGRO_SELLER_ID };
    if (path.startsWith("/order/events?")) return { events: [] };
    if (path.startsWith("/payments/refunds?")) return { refunds: [] };
    const id = path.split("/").pop();
    if (id === "13")
      throw Object.assign(new Error("not found"), { code: "OFFER_NOT_FOUND" });
    return {
      id,
      external: { id: links[Number(id) - 1].sku },
      publication: { status: "ACTIVE" },
      stock: { available: 7 },
    };
  };
  const cms = {
    product: async (id) => ({
      id,
      sku: byRecord.get(id).sku,
      hasVariants: false,
    }),
    stock: async ({ recordId }) => ({
      recordId,
      owner: "NATIVE",
      tracked: true,
      available: 7,
    }),
    reportSync: async (row) => reports.push(row),
  };
  const seen = new Set();
  for (let i = 0; i < 100; i++) {
    now += 15000;
    const app = await connect(api, cms, store, {
      ...config,
      CMSSY_WORKSPACE: "hosted/test",
      CMSSY_ALLOW_WRITES: "on",
      CMSSY_SYNC_REPORTS: "on",
      CMSSY_STOCK_LINKS: JSON.stringify(links),
    });
    const rows = (await app.sync()).inventory;
    assert.equal(rows.length, 10);
    for (const r of rows) {
      seen.add(r.offerId);
      assert.equal(r.status, r.offerId === "13" ? "REVIEW" : "ALIGNED");
    }
  }
  assert.equal(seen.size, 1000);
  assert.deepEqual(reports, [
    { area: "INVENTORY", result: "REVIEW", count: 1000 },
  ]);
});

test("stockout blocks reactivation if the reason for ending changes", async (t) => {
  const x = inventoryCase(t),
    stock = x.cms.stock;
  x.cms.stock = async () => ({ ...(await stock()), available: 0 });
  await x.run();
  await x.run();
  await x.run();
  x.cms.stock = stock;
  x.offer.publication.endedBy = "USER";
  assert.equal((await x.run())[0].status, "REVIEW");
  await x.run();
  await x.run();
  assert.deepEqual(x.commands, [{ stock: { available: 0 } }]);
});
test("stockout rechecks demand before activation", async (t) => {
  const x = inventoryCase(t),
    stock = x.cms.stock;
  x.cms.stock = async () => ({ ...(await stock()), available: 0 });
  await x.run();
  await x.run();
  await x.run();
  x.cms.stock = stock;
  await x.run();
  await x.run();
  x.cms.stock = async () => ({ ...(await stock()), available: 0 });
  assert.equal((await x.run())[0].status, "REVIEW");
  assert.equal(x.offer.publication.status, "ENDED");
  assert.equal(x.commands.length, 2);
});

test("stockout tracks a previously active listing sold out by a buyer", async (t) => {
  const x = inventoryCase(t),
    stock = x.cms.stock;
  x.offer.stock.available = 50;
  await x.run();
  x.offer.publication = { status: "ENDED", endedBy: "EMPTY_STOCK" };
  x.offer.stock.available = 0;
  x.cms.stock = async () => ({ ...(await stock()), available: 0 });
  assert.equal((await x.run())[0].status, "ALIGNED");
  x.cms.stock = stock;
  await x.run();
  await x.run();
  await x.run();
  await x.run();
  assert.equal(x.offer.publication.status, "ACTIVE");
  assert.deepEqual(x.commands, [
    { stock: { available: 50 } },
    { action: "ACTIVATE" },
  ]);
});
