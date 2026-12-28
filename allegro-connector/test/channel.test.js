import test from "node:test";
import assert from "node:assert/strict";
import { sample, mock, config, price } from "./fixture.js";
import { sale, channelSale } from "../src/sale.js";
import { stockLinks, validateChannelLinks } from "../src/inventory.js";
import { connect } from "../src/connector.js";

const MUG = "a".repeat(24),
  CUP = "b".repeat(24),
  SELLER = "123456789";
const pool = () => [
  { offerId: "4001", recordId: MUG, sku: "QA-MUG" },
  { offerId: "4002", recordId: MUG, sku: "QA-MUG", externalId: "ALG-4002" },
];
function twoOffers() {
  const f = sample();
  f.lineItems.push({
    id: "second-line",
    offer: { id: "4002", name: "QA Mug promo", external: { id: "ALG-4002" } },
    quantity: 1,
    price: price("12.30"),
    tax: { rate: "23.00" },
    boughtAt: "2026-12-26T12:00:05.250Z",
  });
  f.summary.totalToPay = price("38.13");
  return f;
}
const channelSettings = (links = pool()) => ({
  ...config,
  CMSSY_CHANNEL_NAMESPACE: "allegro-pl",
  CMSSY_CHANNEL_LINKS: JSON.stringify(links),
});

test("channel links share one product across offers and refuse every unclear mapping", () => {
  const links = pool();
  assert.equal(
    validateChannelLinks(links),
    links,
    "Two offers of one sku and record are the shared pool the channel mode exists for.",
  );
  assert.deepEqual(validateChannelLinks([]), []);
  const [plain, marked] = pool();
  const refused = [
    [{ not: "an array" }, /array/],
    [[null], /Invalid channel link/],
    [[{ ...plain, offerId: 4001 }], /Invalid channel link/],
    [[{ ...plain, recordId: "short" }], /Invalid channel link/],
    [[{ ...plain, sku: " " }], /Invalid channel link/],
    [[{ ...plain, variantId: "blue" }], /Invalid channel link/],
    [[{ ...plain, externalId: "QA-MUG" }], /Invalid channel link/],
    [[{ ...plain, externalId: "" }], /Invalid channel link/],
    [[{ ...plain, externalId: null }], /Invalid channel link/],
    [[plain, { ...marked, offerId: "4001" }], /Duplicate channel offer/],
    [[plain, { ...marked, recordId: CUP }], /Conflicting channel link/],
    [[plain, { ...marked, sku: "QA-CUP" }], /Conflicting channel link/],
    [
      [
        marked,
        {
          offerId: "4003",
          recordId: CUP,
          sku: "QA-CUP",
          externalId: "ALG-4002",
        },
      ],
      /Conflicting channel link/,
    ],
    [
      [
        plain,
        { offerId: "4003", recordId: CUP, sku: "QA-CUP", externalId: "QA-MUG" },
      ],
      /Ambiguous channel link/,
    ],
    [
      [
        { offerId: "4003", recordId: CUP, sku: "QA-CUP", externalId: "QA-MUG" },
        plain,
      ],
      /Ambiguous channel link/,
    ],
  ];
  for (const [links, reason] of refused)
    assert.throws(
      () => validateChannelLinks(links),
      reason,
      "Accepted " + JSON.stringify(links),
    );
});

test("legacy stock links never accept a shared pool or a marker link", () => {
  const settings = (links) => ({
    CMSSY_ALLOW_WRITES: "on",
    CMSSY_WORKSPACE: "hosted/test",
    CMSSY_STOCK_LINKS: JSON.stringify(links),
  });
  const [plain, marked] = pool();
  assert.deepEqual(stockLinks(settings([plain])), [plain]);
  assert.throws(
    () => stockLinks(settings([plain, { ...plain, offerId: "4002" }])),
    /Duplicate stock link/,
    "The single stock writer would push one product level to two offers.",
  );
  assert.throws(
    () => stockLinks(settings([marked])),
    /Invalid stock link/,
    "A marker link belongs to channel mode, the legacy writer compares external.id with the sku.",
  );
});

test("channel sale maps each line through its offer link and keeps the legacy amounts", () => {
  const f = twoOffers();
  const doc = channelSale(f, SELLER, config, pool(), "allegro-pl");
  const { soldAtPrecision, ...rest } = doc;
  const legacy = sale(f, SELLER, config);
  assert.equal(soldAtPrecision, "SECOND");
  assert.deepEqual(
    rest.lines.map(({ id, sku, offer }) => ({ id, sku, offer })),
    [
      {
        id: f.lineItems[0].id,
        sku: "QA-MUG",
        offer: { namespace: "allegro-pl", externalOfferId: "4001" },
      },
      {
        id: "second-line",
        sku: "QA-MUG",
        offer: { namespace: "allegro-pl", externalOfferId: "4002" },
      },
    ],
    "The marker offer must be sold under the linked sku, never under its marker.",
  );
  assert.deepEqual(
    { ...rest, lines: rest.lines.map(({ offer, ...line }) => line) },
    { ...legacy, lines: legacy.lines.map((l) => ({ ...l, sku: "QA-MUG" })) },
    "Channel mode may add attribution only, money and identity come from sale().",
  );
  assert.deepEqual(rest.totals, {
    subtotal: 4230,
    discount: 540,
    shipping: 123,
    tax: 713,
    total: 3813,
  });
});

test("channel sale refuses unmapped offers and links that disagree with the offer", () => {
  const [plain, marked] = pool();
  const refuse = (links, reason, namespace = "allegro-pl", f = twoOffers()) =>
    assert.throws(
      () => channelSale(f, SELLER, config, links, namespace),
      reason,
      "Accepted " + JSON.stringify(links),
    );
  refuse([plain], /Unmapped offer/);
  refuse([], /Unmapped offer/);
  refuse([plain, { ...marked, externalId: "ALG-OTHER" }], /does not match/);
  refuse([plain, { ...plain, offerId: "4002" }], /does not match/);
  refuse([{ ...plain, externalId: "ALG-4001" }, marked], /does not match/);
  refuse([{ ...plain, sku: "QA-CUP" }, marked], /does not match/);
  refuse(
    [plain, { ...marked, sku: "ALG-4002", externalId: "ALG-4002" }],
    /does not match/,
  );
  refuse([plain, marked, { ...marked, sku: "QA-CUP" }], /Ambiguous offer link/);
  refuse(pool(), /namespace/, "");
  refuse(pool(), /namespace/, null);
  const bare = twoOffers();
  delete bare.lineItems[1].offer.external;
  refuse(pool(), /does not match/, "allegro-pl", bare);
});

test("soldAt precision follows the earliest purchase and never overstates it", () => {
  const precision = (...times) => {
    const f = twoOffers();
    times.forEach((at, i) => (f.lineItems[i].boughtAt = at));
    return channelSale(f, SELLER, config, pool(), "allegro-pl").soldAtPrecision;
  };
  assert.equal(
    precision("2026-12-26T12:00:00.123Z", "2026-12-26T12:00:09Z"),
    "MILLISECOND",
  );
  assert.equal(
    precision("2026-12-26T12:00:09.123Z", "2026-12-26T12:00:00Z"),
    "SECOND",
  );
  assert.equal(
    precision("2026-12-26T12:00:00.000Z", "2026-12-26T12:00:00Z"),
    "SECOND",
    "Two lines at the same instant claim only the coarser precision.",
  );
  assert.equal(
    precision("2026-12-26T13:00:00+01:00", "2026-12-26T12:00:09.123Z"),
    "UNKNOWN",
  );
  assert.equal(
    precision("2026-12-26T12:00Z", "2026-12-26T12:00:00.000Z"),
    "UNKNOWN",
  );
});

test("connector sends channel attribution only when channel links are configured", async () => {
  const f = twoOffers(),
    seen = [];
  const cms = { check: async (doc) => seen.push(doc) };
  const run = async (settings) =>
    (await connect(mock(f).api, cms, new Map(), settings)).order(f.id);
  await run(config);
  await run({ ...config, CMSSY_CHANNEL_NAMESPACE: "allegro-pl" });
  await run(channelSettings());
  assert.deepEqual(
    seen.slice(0, 2),
    Array(2).fill(sale(f, SELLER, config)),
    "Without links the legacy document must stay byte for byte, a namespace alone enables nothing.",
  );
  assert.deepEqual(
    seen[2],
    channelSale(f, SELLER, config, pool(), "allegro-pl"),
  );
  assert.deepEqual(
    seen[2].lines.map((l) => l.offer.externalOfferId),
    ["4001", "4002"],
  );
});

test("channel settings fail before any request when they are unsafe", async () => {
  const api = async () => assert.fail("Read the marketplace before validating");
  const start = (settings) => connect(api, {}, new Map(), settings);
  const [plain] = pool();
  await assert.rejects(
    start({
      ...channelSettings(),
      CMSSY_STOCK_LINKS: JSON.stringify([plain]),
    }),
    /cannot be combined/,
    "Legacy stock sync would write offers of a shared pool.",
  );
  await assert.rejects(
    start({ ...channelSettings(), CMSSY_CHANNEL_NAMESPACE: " " }),
    /CMSSY_CHANNEL_NAMESPACE/,
  );
  await assert.rejects(
    start({ ...config, CMSSY_CHANNEL_LINKS: "[" }),
    /CMSSY_CHANNEL_NAMESPACE/,
  );
  await assert.rejects(
    start({ ...channelSettings(), CMSSY_CHANNEL_LINKS: "[" }),
    /Invalid CMSSY_CHANNEL_LINKS JSON/,
  );
  await assert.rejects(
    start(channelSettings([plain, plain])),
    /Duplicate channel offer/,
  );
});

test("an unmapped channel offer stops the event without importing or advancing", async () => {
  const f = twoOffers(),
    store = new Map(),
    imported = [];
  const events = [
    {
      id: "7",
      type: "READY_FOR_PROCESSING",
      order: { checkoutForm: { id: f.id } },
    },
  ];
  const cms = {
    import: async (doc) => {
      imported.push(doc);
      return { account: SELLER, saleId: f.id, status: "NEEDS_MAPPING" };
    },
  };
  const app = await connect(
    mock(f, events).api,
    cms,
    store,
    channelSettings([pool()[0]]),
  );
  await assert.rejects(app.events(), /Unmapped offer/);
  assert.deepEqual(imported, []);
  assert.equal(
    store.has(SELLER + "/cursor"),
    false,
    "A skipped cursor would lose the sale once the link is added.",
  );
});

function cancelled() {
  const f = sample();
  f.status = "CANCELLED";
  const line = f.lineItems[0],
    writes = [],
    reads = [];
  let state = "open",
    available = 48,
    remote = 48;
  const receipt = {
    orderId: "cm1",
    blocked: false,
    lines: [{ recordId: "r", quantity: 2, lineId: line.id, sku: "QA-MUG" }],
  };
  const cms = {
    result: async () => receipt,
    product: async () => {
      reads.push("product");
      return { id: "r", sku: "QA-MUG", hasVariants: false };
    },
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
    if (body) writes.push(path);
    if (path.startsWith("/sale/offer-quantity-change-commands/")) {
      if (!body) return null;
      remote += body.modification.value;
      return {
        id: path.split("/").pop(),
        completedAt: "2026-12-27T00:00:00Z",
        taskCount: { total: 1, success: 1, failed: 0 },
      };
    }
    if (path === "/sale/product-offers/4001")
      return {
        id: "4001",
        external: { id: "QA-MUG" },
        stock: { available: remote },
      };
    return mock(f).api(path, body);
  };
  const links = [{ offerId: "4001", recordId: MUG, sku: "QA-MUG" }];
  return { f, line, cms, api, writes, reads, links };
}

test("channel mode cancels the order without a legacy stock restore", async () => {
  const x = cancelled(),
    store = new Map();
  const legacy = await connect(x.api, x.cms, new Map(), config);
  assert.deepEqual(await legacy.order(x.f.id, true), {
    status: "CANCELED",
    stockSync: "RESTORED",
  });
  assert.equal(
    x.writes.length,
    1,
    "The fixture must be one the legacy writer does restore, otherwise the channel run proves nothing.",
  );
  const y = cancelled();
  const app = await connect(y.api, y.cms, store, channelSettings(y.links));
  assert.deepEqual(await app.order(y.f.id, true), {
    status: "CANCELED",
    stockSync: "REVIEW",
  });
  assert.deepEqual(y.writes, []);
  assert.deepEqual(
    y.reads,
    [],
    "Channel mode must not even plan a per-offer restore for a shared pool.",
  );
  assert.deepEqual(store.get(SELLER + "/cancel/" + y.f.id).lines, []);
  assert.equal(store.get(SELLER + "/review/" + y.f.id).status, "STOCK_REVIEW");
});

test("a legacy cancel journal is never replayed as a stock gain in channel mode", async () => {
  const run = async (settings) => {
    const x = cancelled(),
      key = SELLER + "/cancel/" + x.f.id;
    await x.cms.cancel();
    const store = new Map([
      [
        key,
        {
          orderId: "cm1",
          created: Date.now(),
          lines: [
            {
              offerId: "4001",
              before: 48,
              available: 48,
              id: x.line.id,
              quantity: 2,
              sku: "QA-MUG",
              recordId: "r",
              command: "c1",
            },
          ],
        },
      ],
    ]);
    const app = await connect(x.api, x.cms, store, settings(x.links));
    const result = await app.order(x.f.id, true);
    return { result, writes: x.writes, entry: store.get(key).lines[0] };
  };
  const legacy = await run(() => config);
  assert.equal(
    legacy.result.stockSync,
    "RESTORED",
    "The journal must be one the legacy writer replays, otherwise the channel run proves nothing.",
  );
  assert.deepEqual(legacy.writes, ["/sale/offer-quantity-change-commands/c1"]);
  const channel = await run(channelSettings);
  assert.deepEqual(channel.result, { status: "CANCELED", stockSync: "REVIEW" });
  assert.deepEqual(channel.writes, []);
  assert.equal(channel.entry.sent, undefined);
});

test("channel mode refuses the legacy publish command and runs no stock sweep", async () => {
  const f = sample(),
    line = f.lineItems[0].id,
    { api, offer } = mock(f);
  const cms = {
    result: async () => ({
      orderId: "o",
      lines: [{ recordId: "r", lineId: line, sku: "QA-MUG" }],
    }),
    product: async () => ({ id: "r", sku: "QA-MUG", hasVariants: false }),
    stock: async () => ({
      recordId: "r",
      tracked: true,
      owner: "NATIVE",
      available: 40,
    }),
  };
  const links = [{ offerId: "4001", recordId: MUG, sku: "QA-MUG" }];
  const legacy = await connect(api, cms, new Map(), config);
  assert.equal((await legacy.stock(f.id, line, true)).verified, true);
  offer.stock.available = 60;
  const app = await connect(api, cms, new Map(), channelSettings(links));
  await assert.rejects(app.stock(f.id, line, true), /channel mode/);
  assert.equal(offer.stock.available, 60);
  assert.equal((await app.stock(f.id, line)).available, 40);
  assert.equal((await app.sync()).inventory, undefined);
  assert.equal(offer.stock.available, 60);
});

test("noncanonical links and a reassigned SKU stop before stock is drawn", async () => {
  const [plain] = pool();
  for (const sku of [" QA-MUG ", "Cafe\u0301"])
    assert.throws(
      () => validateChannelLinks([{ ...plain, sku }]),
      /Invalid channel link/,
    );
  const f = sample(),
    writes = [];
  const cms = {
    result: async () => null,
    product: async () => ({ id: MUG, sku: "OTHER", hasVariants: false }),
    import: async (doc) => writes.push(doc),
  };
  const app = await connect(mock(f).api, cms, new Map(), channelSettings());
  await assert.rejects(app.order(f.id, true), /Product link changed/);
  assert.deepEqual(writes, []);
});

test("replaying a sale from before channel mode retains the original document", async () => {
  const f = sample(),
    old = sale(f, SELLER, config),
    calls = [];
  const receipt = {
    saleId: f.id,
    account: SELLER,
    status: "IMPORTED",
    orderId: "ord",
    lines: [
      { lineId: f.lineItems[0].id, recordId: MUG, sku: "QA-MUG", quantity: 2 },
    ],
  };
  const cms = {
    result: async () => receipt,
    check: async (doc) => {
      if (doc.soldAtPrecision)
        throw Object.assign(Error("Legacy"), { code: "CONFLICT" });
      assert.deepEqual(doc, old);
      return { imported: true };
    },
    import: async (doc) => {
      calls.push(doc);
      return receipt;
    },
  };
  const app = await connect(mock(f).api, cms, new Map(), channelSettings());
  assert.equal((await app.order(f.id, true)).status, "IMPORTED");
  assert.deepEqual(calls, []);
});
test("an unresolved line or a binding conflict keeps the cursor before payment", async () => {
  const f = sample(),
    store = new Map();
  const events = [
    {
      id: "7",
      type: "READY_FOR_PROCESSING",
      order: { checkoutForm: { id: f.id } },
    },
  ];
  const cms = {
    result: async () => null,
    product: async () => ({ id: MUG, sku: "QA-MUG", hasVariants: false }),
    import: async () => ({
      account: SELLER,
      saleId: f.id,
      status: "NEEDS_MAPPING",
    }),
  };
  const app = await connect(mock(f, events).api, cms, store, channelSettings());
  await assert.rejects(app.events(), /awaits mapping/);
  const line = {
    lineId: f.lineItems[0].id,
    recordId: MUG,
    quantity: 2,
    sku: "QA-MUG",
    offerSource: { status: "CONFLICT" },
  };
  cms.import = async () => ({
    account: SELLER,
    saleId: f.id,
    status: "IMPORTED",
    orderId: "order",
    lines: [line],
  });
  await assert.rejects(app.events(), /mapping changed/);
  assert.equal(store.size, 0);
  line.offerSource.status = "MATCHED";
  await app.events();
  assert.equal(store.get(SELLER + "/cursor"), "7");
});
