import test from "node:test";
import assert from "node:assert/strict";
import { seller } from "../src/api.js";
import { createAllegroMarketplace } from "../src/channel.js";
import {
  createConnector,
  createFakeCmssy,
  MarketplaceError,
  tickingClock,
} from "../../channel-connector/src/index.mjs";

const SELLER = "42";
const WORKSPACE = "a".repeat(24);
const ACCOUNT = "b".repeat(24);
const HOST = "https://api.allegro.pl.allegrosandbox.pl";
const OPERATION =
  "/sale/product-offers/9001/operations/11111111-2222-3333-4444-555555555555";
const pln = (amountMinor) => ({ amountMinor, currency: "PLN" });
const profile = () => ({
  titlePrefix: "QA ",
  sku: "MUG-1",
  initialQuantity: 7,
  categories: [
    { id: "257933", name: "QA mugs", parentId: null, schemaVersion: "qa-1" },
  ],
  schemas: {
    257933: {
      version: "qa-1",
      schema: {
        fields: [{ id: "note", label: "Note", type: "TEXT", required: false }],
      },
    },
  },
  template: {
    categoryId: "257933",
    productSet: [{ product: { id: "product-qa" } }],
    delivery: { shippingRates: { id: "rates-qa" }, handlingTime: "PT24H" },
    location: { city: "Warszawa", countryCode: "PL", postCode: "00-001" },
    parameters: [{ id: "11323", valuesIds: ["11323_1"] }],
  },
  imported: [{ id: "7001", externalId: "QA-MUG" }],
});
const create = (title = "QA blue mug", price = pln(4900)) => ({
  type: "CREATE",
  offer: {
    sku: "MUG-1",
    title,
    description: null,
    media: [],
    attributes: [{ key: "sku", value: "MUG-1" }],
    categoryId: "257933",
    values: [],
    price,
  },
});

function sandbox() {
  const world = {
    me: SELLER,
    offers: new Map(),
    operations: new Map(),
    calls: [],
    bodies: [],
    waits: [],
    journal: new Map(),
    write: "sync",
    hidden: 0,
    pending: 1,
    retryAfter: 120,
    next: 9001,
    now: Date.parse("2026-12-01T10:00:00.000Z"),
  };
  const put = (id, patch) => {
    const old = world.offers.get(id) ?? {};
    world.offers.set(id, {
      ...old,
      ...patch,
      id,
      sellingMode: { ...old.sellingMode, ...patch.sellingMode },
      stock: { ...old.stock, ...patch.stock },
      updatedAt: "rev-" + world.calls.length,
    });
  };
  world.seed = (id, externalId, extra = {}) =>
    put(id, {
      name: "QA seeded mug",
      external: { id: externalId },
      productSet: [{ product: { id: "product-qa" } }],
      sellingMode: {
        format: "BUY_NOW",
        price: { amount: "30.00", currency: "PLN" },
      },
      stock: { available: 5, unit: "UNIT" },
      publication: { status: "ACTIVE" },
      ...extra,
    });
  world.count = (prefix) =>
    world.calls.filter((call) => call.startsWith(prefix)).length;
  world.request = async (method, path, body) => {
    world.calls.push(method + " " + path);
    if (path === "/me") return { status: 200, data: { id: world.me } };
    const reply = (
      status,
      data = null,
      location = null,
      retryAfter = null,
    ) => ({
      status,
      data,
      location,
      retryAfter,
    });
    if (method === "GET" && world.operations.has(path)) {
      const operation = world.operations.get(path);
      if (operation.left-- > 0) return reply(202, null, null, world.retryAfter);
      operation.run?.();
      operation.run = null;
      return reply(303, null, operation.location);
    }
    if (method === "GET" && path.startsWith("/sale/offers?external.id=")) {
      const marker = new URLSearchParams(path.split("?")[1]).get("external.id");
      const offers =
        world.hidden-- > 0
          ? []
          : [...world.offers.values()]
              .filter((offer) => offer.external.id === marker)
              .map(({ id }) => ({ id }));
      return reply(200, { offers });
    }
    const id = path.split("/")[3] ?? String(world.next);
    if (method === "GET")
      return world.offers.has(id)
        ? reply(200, structuredClone(world.offers.get(id)))
        : reply(404);
    world.bodies.push(body);
    const mode = world.write;
    world.write = "sync";
    if (typeof mode === "number") return reply(mode, null, null, 7);
    if (mode === "dropped") throw new Error("socket hang up");
    const run = () =>
      put(id, {
        ...structuredClone(body),
        ...(method === "POST" &&
          world.createdAt && { createdAt: world.createdAt }),
      });
    if (method === "POST") world.next++;
    if (mode === "accepted" || mode === "garbled") {
      const location = "/sale/product-offers/" + id + OPERATION.slice(25);
      world.operations.set(location, {
        left: world.pending,
        run,
        location: world.redirect ?? "/sale/product-offers/" + id,
      });
      return reply(
        202,
        { id },
        mode === "garbled" ? "/sale/elsewhere" : location,
        world.retryAfter,
      );
    }
    run();
    if (mode === "lost") throw new Error("socket hang up");
    if (mode === "crossed") return reply(200, { id: "7002" });
    return reply(
      method === "POST" ? 201 : 200,
      structuredClone(world.offers.get(id)),
    );
  };
  world.store = {
    get: (key) => world.journal.get(key),
    put: (key, entry) =>
      world.journal.set(key, JSON.parse(JSON.stringify(entry))),
  };
  world.entry = (key) =>
    world.journal.get(
      ["allegro", SELLER, WORKSPACE, ACCOUNT, "apply", key].join("/"),
    );
  world.open = (options = {}) =>
    createAllegroMarketplace({
      request: world.request,
      journal: world.store,
      environment: "sandbox",
      sellerId: SELLER,
      workspaceId: WORKSPACE,
      accountId: ACCOUNT,
      profile: profile(),
      clock: () => new Date(world.now),
      wait: async (ms) => {
        world.waits.push(ms);
        world.now += ms;
      },
      ...options,
    });
  world.seed("7001", "QA-MUG");
  return world;
}

const refused = (code) => (error) => {
  assert.ok(
    error instanceof MarketplaceError,
    "Expected a refusal the engine reports as REJECTED, got: " + error.message,
  );
  assert.equal(error.code, code);
  return true;
};
const unknown = (error) => {
  assert.ok(
    !(error instanceof MarketplaceError),
    "An unknown outcome must not look like a refusal, the engine would report REJECTED",
  );
  assert.match(error.message, /outcome is unknown|socket hang up/);
  return true;
};

test("sandbox request returns the raw outcome and never replays a write", async (t) => {
  const store = new Map([
    [
      "auth-client",
      { access: "access", refresh: "refresh", until: Date.now() + 3600000 },
    ],
  ]);
  const seen = [];
  let unauthorized = 2;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    seen.push([
      options.method,
      url,
      options.redirect,
      options.headers?.authorization,
    ]);
    if (url.endsWith("/token"))
      return Response.json({
        access_token: "fresh",
        refresh_token: "next",
        expires_in: 3600,
      });
    if (url.endsWith("/me")) return Response.json({ id: "42" });
    if (unauthorized-- > 0) return Response.json({}, { status: 401 });
    return Response.json(
      { id: "9001" },
      {
        status: 202,
        headers: { location: HOST + OPERATION, "retry-after": "120" },
      },
    );
  });
  const { request, api } = seller(
    { ALLEGRO_CLIENT_ID: "client", ALLEGRO_CLIENT_SECRET: "hidden" },
    store,
  );
  assert.equal(typeof api, "function", "the existing api() must stay exported");
  assert.equal((await request("GET", "/me")).data.id, "42");
  assert.deepEqual(
    await request("POST", "/sale/product-offers", { name: "QA" }),
    {
      status: 401,
      data: {},
      location: null,
      retryAfter: null,
    },
  );
  assert.deepEqual(
    seen.splice(0),
    [
      ["GET", HOST + "/me", "manual", "Bearer access"],
      ["POST", HOST + "/sale/product-offers", "manual", "Bearer access"],
    ],
    "A 401 on a write must come back as is: a second POST could create a second offer",
  );
  assert.deepEqual(await request("GET", "/sale/product-offers/9001"), {
    status: 202,
    data: { id: "9001" },
    location: OPERATION,
    retryAfter: 120,
  });
  assert.deepEqual(
    seen.map(([method, url, , authorization]) => [method, url, authorization]),
    [
      ["GET", HOST + "/sale/product-offers/9001", "Bearer access"],
      [
        "POST",
        "https://allegro.pl.allegrosandbox.pl/auth/oauth/token",
        "Basic Y2xpZW50OmhpZGRlbg==",
      ],
      ["GET", HOST + "/sale/product-offers/9001", "Bearer fresh"],
    ],
    "A read is repeated once with a refreshed token",
  );
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(null, {
      status: 303,
      headers: {
        location: "https://evil.example/sale/product-offers/9001",
        "retry-after": "soon",
      },
    }),
  );
  assert.deepEqual(await request("GET", "/sale/product-offers/9001"), {
    status: 303,
    data: null,
    location: null,
    retryAfter: null,
  });
  const calls = globalThis.fetch.mock.callCount();
  for (const [method, path, body] of [
    ["GET", "//evil.example/me"],
    ["GET", "@evil.example/me"],
    ["GET", "/me?access_token=x"],
    ["GET", "/me?key=fresh"],
    ["GET", "/me?key=hidden"],
    ["GET", "/me", {}],
    ["POST", "/sale/product-offers"],
    ["PUT", "/sale/product-offers/1", {}],
    ["DELETE", "/sale/product-offers/1"],
  ])
    await assert.rejects(
      request(method, path, body),
      /Unsafe sandbox path|Unsupported sandbox request/,
      method + " " + path + " must be refused before it leaves the process",
    );
  assert.equal(globalThis.fetch.mock.callCount(), calls);
});

test("a write leaves only with the token GET /me answered for", async (t) => {
  const login = (access) => ({
    access,
    refresh: "r-" + access,
    until: Date.now() + 3600000,
  });
  const store = new Map([["auth-client", login("first")]]);
  const owner = { first: "42", renewed: "42", again: "42", stranger: "43" };
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const bearer = options.headers.authorization.slice(7);
    seen.push(options.method + " " + new URL(url).pathname + " " + bearer);
    return url.endsWith("/me")
      ? Response.json({ id: owner[bearer] })
      : Response.json({ id: "9001" }, { status: 201 });
  });
  const { request } = seller(
    { ALLEGRO_CLIENT_ID: "client", ALLEGRO_CLIENT_SECRET: "hidden" },
    store,
  );
  const post = () => request("POST", "/sale/product-offers", { name: "QA" });
  const unsent = (error) => {
    assert.equal(error.code, "SELLER_UNVERIFIED");
    return true;
  };
  await assert.rejects(
    post(),
    unsent,
    "No GET /me yet: nobody knows whose token this is",
  );
  assert.deepEqual(seen, [], "An unverified write must not reach Allegro");
  await request("GET", "/me");
  assert.equal((await post()).status, 201);
  store.set("auth-client", login("renewed"));
  assert.equal((await post()).status, 201);
  assert.deepEqual(
    seen.splice(0),
    [
      "GET /me first",
      "POST /sale/product-offers first",
      "GET /me renewed",
      "POST /sale/product-offers renewed",
    ],
    "A renewed token is asked for its seller before it carries a write",
  );
  assert.equal((await post()).status, 201);
  assert.deepEqual(seen.splice(0), ["POST /sale/product-offers renewed"]);
  store.set("auth-client", login("again"));
  await request("GET", "/me");
  assert.equal((await post()).status, 201);
  assert.deepEqual(
    seen.splice(0),
    ["GET /me again", "POST /sale/product-offers again"],
    "The caller's own GET /me already vouches for the new token",
  );
  store.set("auth-client", login("stranger"));
  await assert.rejects(
    post(),
    unsent,
    "The auth file now holds seller 43: the offer of seller 42 must not be posted there",
  );
  assert.deepEqual(seen, ["GET /me stranger"]);
});

test("only the sandbox with a complete profile is accepted", async () => {
  const world = sandbox();
  assert.throws(() => world.open({ environment: "production" }), /Sandbox/);
  assert.throws(() => world.open({ environment: undefined }), /Sandbox/);
  assert.throws(() => world.open({ sellerId: "seller" }), /sellerId/);
  assert.throws(() => world.open({ journal: {} }), /journal/);
  assert.throws(() => world.open({ waitBudgetMs: 20001 }), /waitBudgetMs/);
  for (const broken of [
    { titlePrefix: " " },
    { sku: undefined },
    { initialQuantity: undefined },
    { initialQuantity: 0 },
    { imported: [{ id: "7001", externalId: "QA-MUG", sku: "" }] },
    { imported: [...profile().imported, { id: "7002", externalId: "QA-MUG" }] },
    { template: { ...profile().template, productSet: [] } },
    { template: { ...profile().template, delivery: undefined } },
    { imported: [{ id: "7001" }] },
    { imported: [...profile().imported, ...profile().imported] },
  ])
    assert.throws(
      () => world.open({ profile: { ...profile(), ...broken } }),
      /profile|template|Imported/,
      "A profile with " + Object.keys(broken) + " broken must not start",
    );
  const market = world.open();
  assert.deepEqual(market.identity(), {
    marketplace: "allegro",
    account: "42",
    namespace: "offers",
  });
  assert.deepEqual(await market.categories(), profile().categories);
  assert.deepEqual(await market.schema("257933"), profile().schemas[257933]);
  assert.equal(await market.schema("constructor"), null);
});

test("CREATE posts the fixed template once and confirms the active offer", async () => {
  const world = sandbox();
  const market = world.open();
  const done = await market.apply("k1", create());
  assert.deepEqual(done, {
    externalOfferId: "9001",
    namespace: "offers",
    at: "2026-12-01T10:00:00.000Z",
  });
  assert.equal(world.bodies.length, 1);
  const marker = world.bodies[0].external.id;
  assert.match(marker, /^[a-f0-9]{32}$/);
  assert.deepEqual(world.bodies[0], {
    name: "QA blue mug",
    external: { id: marker },
    productSet: [{ product: { id: "product-qa" } }],
    sellingMode: {
      format: "BUY_NOW",
      price: { amount: "49.00", currency: "PLN" },
    },
    stock: { available: 7, unit: "UNIT" },
    publication: { status: "ACTIVE" },
    delivery: { shippingRates: { id: "rates-qa" }, handlingTime: "PT24H" },
    location: { city: "Warszawa", countryCode: "PL", postCode: "00-001" },
    parameters: [{ id: "11323", valuesIds: ["11323_1"] }],
  });
  assert.deepEqual(await market.apply("k1", create()), done);
  assert.deepEqual(await world.open().result("k1"), done);
  assert.equal(world.count("POST"), 1, "A replayed key must not post again");
  await assert.rejects(
    market.apply("k1", create("QA blue mug", pln(5000))),
    refused("IDEMPOTENCY_CONFLICT"),
    "A key reused for another action must not return the first result",
  );
  await market.apply("k2", create("QA red mug", pln(105)));
  assert.equal(world.bodies[1].sellingMode.price.amount, "1.05");
  assert.notEqual(
    world.bodies[1].external.id,
    marker,
    "Each key needs its own marker or reconciliation finds two offers",
  );
  for (const scope of [
    { accountId: "c".repeat(24) },
    { workspaceId: "d".repeat(24) },
  ]) {
    const elsewhere = sandbox();
    elsewhere.journal = world.journal;
    elsewhere.journal.delete(
      ["allegro", WORKSPACE, ACCOUNT, "seller"].join("/"),
    );
    await elsewhere.open(scope).apply("k1", create());
    assert.equal(
      elsewhere.count("POST"),
      1,
      "Key k1 of another " +
        Object.keys(scope) +
        " is a different write, not a replay",
    );
    assert.notEqual(elsewhere.bodies[0].external.id, marker);
  }
  const seen = await market.offer("9001");
  assert.deepEqual(
    { ...seen, version: typeof seen.version },
    {
      id: "9001",
      title: "QA blue mug",
      sku: "MUG-1",
      state: "ACTIVE",
      price: pln(4900),
      quantity: 7,
      version: "string",
    },
    "The view carries the profile SKU and the fixture stock, never the marker",
  );
  const relabelled = {
    ...profile(),
    imported: [{ id: "7001", externalId: "QA-MUG", sku: "MUG-OLD" }],
  };
  assert.equal(
    (await sandbox().open({ profile: relabelled }).offer("7001")).sku,
    "MUG-OLD",
  );
  assert.equal((await market.offer("7001")).sku, "MUG-1");
  world.seed("8000", "FOREIGN");
  assert.deepEqual(
    (await market.offers()).items.map((offer) => offer.id),
    ["7001", "9001", "9002"],
    "The list holds the imported and the created offers and nothing else",
  );
  const paged = await market.offers({ limit: 2 });
  assert.equal(paged.next, "9001");
  assert.deepEqual(
    (await market.offers({ after: paged.next, limit: 2 })).items.map(
      (o) => o.id,
    ),
    ["9002"],
  );
  assert.equal(await market.offer("8000"), null);
  assert.equal(world.count("GET /sale/product-offers/8000"), 0);
});

test("CREATE refuses anything outside the template before writing", async () => {
  const world = sandbox();
  const market = world.open();
  const cases = [
    [create("QA mug", null), "INVALID_FIELD"],
    [create("QA mug", { amountMinor: 4900, currency: "EUR" }), "INVALID_FIELD"],
    [create("QA mug", pln(0)), "INVALID_FIELD"],
    [create("Blue mug"), "INVALID_FIELD"],
    [create("QA " + "x".repeat(73)), "INVALID_FIELD"],
    [
      { ...create(), offer: { ...create().offer, sku: "MUG-2" } },
      "INVALID_FIELD",
    ],
    [
      { ...create(), offer: { ...create().offer, categoryId: "other" } },
      "INVALID_FIELD",
    ],
    [
      { ...create(), offer: { ...create().offer, description: "Long text" } },
      "UNSUPPORTED",
    ],
    [
      { ...create(), offer: { ...create().offer, media: [{ url: "x" }] } },
      "UNSUPPORTED",
    ],
    [
      {
        ...create(),
        offer: { ...create().offer, values: [{ fieldId: "note" }] },
      },
      "UNSUPPORTED",
    ],
  ];
  for (const [index, [action, code]] of cases.entries())
    await assert.rejects(market.apply("bad-" + index, action), refused(code));
  assert.equal(world.count("POST"), 0);
  assert.equal(await market.result("bad-0"), null);
});

test("a lost POST response is reconciled by marker and never posted again", async () => {
  const world = sandbox();
  const market = world.open();
  world.write = "lost";
  world.hidden = 1;
  await assert.rejects(market.apply("k1", create()), unknown);
  assert.deepEqual((await world.open().result("k1"))?.externalOfferId, "9001");
  assert.deepEqual(
    world.waits,
    [5000],
    "The offer list lags, the lookup waits and retries",
  );
  assert.equal(world.count("POST"), 1);
  assert.deepEqual(
    (await market.offers()).items.map((o) => o.id),
    ["7001", "9001"],
  );

  world.write = "dropped";
  await assert.rejects(market.apply("k2", create()), unknown);
  assert.equal(await market.result("k2"), null, "No offer carries the marker");
  await assert.rejects(world.open().apply("k2", create()), unknown);
  assert.equal(
    world.count("POST"),
    2,
    "An unknown outcome must not be posted again",
  );

  world.write = "lost";
  await assert.rejects(market.apply("k3", create()), unknown);
  world.seed("9500", world.bodies[2].external.id);
  assert.equal(await market.result("k3"), null, "Two offers share the marker");

  world.write = "lost";
  await assert.rejects(market.apply("k4", create()), unknown);
  world.seed("9003", world.bodies[3].external.id, { name: "QA other mug" });
  assert.equal(
    await market.result("k4"),
    null,
    "The name differs from the request",
  );
  world.seed("9003", world.bodies[3].external.id, {
    name: "QA blue mug",
    sellingMode: { price: { amount: "49.01", currency: "PLN" } },
  });
  assert.equal(
    await market.result("k4"),
    null,
    "The price differs from the request",
  );
  world.seed("9003", world.bodies[3].external.id, {
    name: "QA blue mug",
    sellingMode: { price: { amount: "49.00", currency: "PLN" } },
    productSet: [{ product: { id: "another" } }],
  });
  assert.equal(
    await market.result("k4"),
    null,
    "The product differs from the request",
  );
  const matching = {
    name: "QA blue mug",
    sellingMode: { price: { amount: "49.00", currency: "PLN" } },
  };
  world.seed("9003", world.bodies[3].external.id, {
    ...matching,
    publication: { status: "INACTIVE" },
  });
  assert.equal(
    await market.result("k4"),
    null,
    "An inactive offer is not a published one",
  );
  assert.equal(world.count("POST"), 4);
  assert.equal(
    await market.offer("9003"),
    null,
    "An unconfirmed offer stays off the allowlist",
  );
  world.seed("9003", world.bodies[3].external.id, matching);
  assert.equal(
    (await market.result("k4")).externalOfferId,
    "9003",
    "Marker, name, price, product and ACTIVE all match: only now is the offer confirmed",
  );
});

test("a 202 is followed within the wait budget and only to its own offer", async () => {
  const world = sandbox();
  const market = world.open();
  world.write = "accepted";
  world.retryAfter = 5;
  const done = await market.apply("k1", create());
  assert.equal(done.externalOfferId, "9001");
  assert.deepEqual(
    world.waits,
    [5000, 5000],
    "Retry-After is 5 seconds, twice",
  );
  assert.equal(world.count("GET " + OPERATION), 2);

  world.write = "accepted";
  world.pending = 0;
  world.retryAfter = 120;
  world.waits.length = 0;
  await assert.rejects(
    market.apply("k2", create()),
    unknown,
    "Retry-After 120 outlives the 20 second budget and the command lease",
  );
  assert.equal(await market.result("k2"), null);
  await assert.rejects(market.apply("k2", create()), unknown);
  assert.deepEqual(
    world.waits,
    [],
    "A poll before Retry-After must not be sent",
  );
  assert.equal(world.count("GET /sale/product-offers/9002/operations"), 0);
  assert.deepEqual(
    [world.entry("k2").state, world.entry("k2").operation],
    ["SENT", "/sale/product-offers/9002" + OPERATION.slice(25)],
    "The operation must stay in the journal or nobody can follow it later",
  );
  world.now += 120000;
  assert.equal((await world.open().result("k2")).externalOfferId, "9002");
  assert.equal(
    world.count("POST"),
    2,
    "Following the operation must not post again",
  );

  world.write = "accepted";
  world.pending = 5;
  world.retryAfter = 5;
  await assert.rejects(market.apply("k3", create()), unknown);
  assert.equal(world.count("GET /sale/product-offers/9003/operations"), 3);

  world.pending = 0;
  world.waits.length = 0;
  await assert.rejects(
    market.apply("late", create(), { deadlineMs: world.now }),
    refused("DEADLINE_EXCEEDED"),
    "A write that starts at the deadline would land after the lease",
  );
  assert.equal(world.count("POST"), 3);
  assert.equal(await market.result("late"), null);
  await assert.rejects(
    market.apply("late", create(), { deadlineMs: "soon" }),
    /deadlineMs/,
  );
  world.write = "accepted";
  await assert.rejects(
    market.apply("k6", create(), { deadlineMs: world.now + 4999 }),
    unknown,
  );
  assert.equal(
    await market.result("k6", { deadlineMs: world.now + 4999 }),
    null,
  );
  assert.deepEqual(world.waits, [], "A sleep must not end after the deadline");
  assert.equal(
    (await market.result("k6", { deadlineMs: world.now + 5000 }))
      .externalOfferId,
    "9004",
  );
  assert.deepEqual(world.waits, [5000]);

  world.write = "accepted";
  world.retryAfter = 0;
  world.redirect = "/sale/product-offers/7001";
  await assert.rejects(world.open().apply("k4", create()), unknown);
  assert.equal(
    await world.open().result("k4"),
    null,
    "A redirect to another offer must not confirm this one",
  );

  world.write = "garbled";
  world.redirect = undefined;
  await assert.rejects(world.open().apply("k5", create()), unknown);
  assert.equal(
    world.count("GET /sale/elsewhere"),
    0,
    "A malformed Location is never followed",
  );
  assert.equal(world.count("POST"), 6);
});

test("PRICE, CONTENT and STATE each patch one field of an allowed offer", async () => {
  const world = sandbox();
  const market = world.open();
  const content = { ...create("QA green mug").offer, price: undefined };
  await market.apply("p", { type: "PRICE", offerId: "7001", price: pln(3150) });
  await market.apply("c", { type: "CONTENT", offerId: "7001", content });
  assert.deepEqual(world.bodies, [
    { sellingMode: { price: { amount: "31.50", currency: "PLN" } } },
    { name: "QA green mug" },
  ]);
  assert.deepEqual(
    world.calls.filter((call) => call.startsWith("PATCH")),
    ["PATCH /sale/product-offers/7001", "PATCH /sale/product-offers/7001"],
  );
  const seen = await market.offer("7001");
  assert.deepEqual(
    [seen.title, seen.price, seen.sku],
    ["QA green mug", pln(3150), "MUG-1"],
  );
  for (const [action, code] of [
    [
      {
        type: "CONTENT",
        offerId: "7001",
        content: { ...content, description: "More" },
      },
      "UNSUPPORTED",
    ],
    [
      {
        type: "CONTENT",
        offerId: "7001",
        content: { ...content, title: "Green mug" },
      },
      "INVALID_FIELD",
    ],
    [{ type: "PRICE", offerId: "7001", price: pln(1.5) }, "INVALID_FIELD"],
    [{ type: "STATE", offerId: "7001", state: "PAUSED" }, "UNSUPPORTED"],
    [{ type: "PRICE", offerId: "8000", price: pln(100) }, "NOT_FOUND"],
    [{ type: "PRICE", offerId: "__proto__", price: pln(100) }, "NOT_FOUND"],
  ])
    await assert.rejects(
      market.apply("bad-" + digestOf(action), action),
      refused(code),
    );
  world.seed("8000", "FOREIGN");
  await assert.rejects(
    market.apply("foreign", {
      type: "PRICE",
      offerId: "8000",
      price: pln(100),
    }),
    refused("NOT_FOUND"),
  );
  assert.equal(world.count("PATCH"), 2);
  assert.equal(world.count("GET /sale/product-offers/8000"), 0);
  world.seed("7001", "RENAMED");
  await assert.rejects(
    market.apply("moved", { type: "PRICE", offerId: "7001", price: pln(100) }),
    /not the allowed offer/,
    "An imported offer whose external id changed is no longer the matched offer",
  );
  for (const [drift, why] of [
    [{ name: "Blue mug" }, "the title left the QA prefix"],
    [
      { productSet: [{ product: { id: "another" } }] },
      "the offer sells another product",
    ],
  ]) {
    world.seed("7001", "QA-MUG", drift);
    const outside = /not the allowed offer/;
    const price = { type: "PRICE", offerId: "7001", price: pln(100) };
    await assert.rejects(
      market.apply("drift-" + why, price),
      outside,
      "No patch: " + why,
    );
    await assert.rejects(market.offer("7001"), outside, "No read: " + why);
    await assert.rejects(market.offers(), outside, "No import: " + why);
  }
  assert.equal(world.count("PATCH"), 2);
  world.seed("7001", "QA-MUG");
  await market.apply("e", { type: "STATE", offerId: "7001", state: "ENDED" });
  assert.deepEqual(world.bodies[2], { publication: { status: "ENDED" } });
  assert.equal((await market.offer("7001")).state, "ENDED");
  assert.deepEqual((await market.offers()).items, []);
  await assert.rejects(
    market.apply("late", { type: "PRICE", offerId: "7001", price: pln(100) }),
    refused("ENDED"),
  );
  assert.equal(world.count("PATCH"), 3);
});
const digestOf = (action) => JSON.stringify(action).length + action.type;

test("QUANTITY needs the version just read and a guard for increases", async () => {
  const world = sandbox();
  const asked = [];
  const market = world.open();
  const guarded = world.open({
    allowIncrease: async (change) => {
      asked.push(change);
      return change.to === 8;
    },
  });
  const first = await market.offer("7001");
  const quantity = (key, value, ifVersion, from = market) =>
    from.apply(key, {
      type: "QUANTITY",
      offerId: "7001",
      quantity: value,
      ifVersion,
    });
  await assert.rejects(quantity("q0", 3, "stale"), refused("VERSION_MISMATCH"));
  await assert.rejects(
    quantity("q1", -1, first.version),
    refused("INVALID_FIELD"),
  );
  await assert.rejects(
    quantity("q2", 6, first.version),
    refused("UNSUPPORTED"),
    "Without a guard an increase could resell stock that a pending sale took",
  );
  await assert.rejects(
    quantity("q3", 9, first.version, guarded),
    refused("UNSUPPORTED"),
  );
  assert.equal(world.count("PATCH"), 0);
  await quantity("q4", 3, first.version);
  assert.deepEqual(world.bodies, [{ stock: { available: 3 } }]);
  const second = await market.offer("7001");
  assert.equal(second.quantity, 3);
  assert.notEqual(second.version, first.version);
  await assert.rejects(
    quantity("q5", 2, first.version),
    refused("VERSION_MISMATCH"),
    "The version from before the write no longer describes the offer",
  );
  world.seed("7001", "QA-MUG", { stock: { available: 3 } });
  await assert.rejects(
    quantity("q6", 2, second.version),
    refused("VERSION_MISMATCH"),
    "Same quantity but a later update: the offer changed since the read",
  );
  const third = await market.offer("7001");
  await quantity("q7", 8, third.version, guarded);
  assert.deepEqual(asked, [
    { offerId: "7001", from: 5, to: 9 },
    { offerId: "7001", from: 3, to: 8 },
  ]);
  assert.equal((await market.offer("7001")).quantity, 8);
  assert.equal(world.count("PATCH"), 2);
  const fourth = await market.offer("7001");
  const raced = world.open({
    allowIncrease: async () => {
      world.seed("7001", "QA-MUG", { stock: { available: 6 } });
      return true;
    },
  });
  await assert.rejects(
    quantity("q8", 9, fourth.version, raced),
    refused("VERSION_MISMATCH"),
    "Two units sold while the guard ran: writing 9 would put them back on sale",
  );
  assert.equal(world.count("PATCH"), 2);
});

test("a PATCH is confirmed only after Allegro acknowledged it, never resent", async () => {
  const world = sandbox();
  world.retryAfter = 1;
  const market = world.open();
  const price = (amount) => ({
    type: "PRICE",
    offerId: "7001",
    price: pln(amount),
  });
  world.write = "lost";
  await assert.rejects(market.apply("p1", price(3100)), unknown);
  assert.equal(world.offers.get("7001").sellingMode.price.amount, "31.00");
  assert.equal(
    await world.open().result("p1"),
    null,
    "The offer shows 31.00 but no answer names this write: anyone could have set it",
  );
  await assert.rejects(market.apply("p1", price(3100)), unknown);

  world.write = "dropped";
  await assert.rejects(market.apply("p2", price(3200)), unknown);
  assert.equal(
    await market.result("p2"),
    null,
    "The offer still shows the old price",
  );
  await assert.rejects(market.apply("p2", price(3200)), unknown);

  world.write = 500;
  await assert.rejects(market.apply("p3", price(3300)), unknown);
  await assert.rejects(market.apply("p3", price(3300)), unknown);

  world.write = "accepted";
  world.pending = 0;
  assert.equal((await market.apply("p4", price(3400))).externalOfferId, "7001");
  assert.equal((await market.offer("7001")).price.amountMinor, 3400);

  world.write = 422;
  await assert.rejects(market.apply("p5", price(3500)), refused("REJECTED"));
  assert.equal(await market.result("p5"), null);
  world.write = 429;
  await assert.rejects(market.apply("p5", price(3500)), (error) => {
    refused("RATE_LIMITED")(error);
    assert.equal(error.retryAfterSeconds, 7);
    return true;
  });
  assert.equal((await market.apply("p5", price(3500))).externalOfferId, "7001");
  world.write = "crossed";
  await assert.rejects(
    market.apply("p6", price(3600)),
    unknown,
    "An answer naming another offer must not confirm this one",
  );
  assert.equal(world.offers.get("7001").sellingMode.price.amount, "36.00");
  assert.equal(
    await market.result("p6"),
    null,
    "The crossed answer stays unknown",
  );
  world.write = "garbled";
  await assert.rejects(market.apply("p7", price(3700)), unknown);
  world.seed("7001", "QA-MUG", {
    sellingMode: { price: { amount: "37.00", currency: "PLN" } },
  });
  assert.equal(
    await market.result("p7"),
    null,
    "A 202 without a usable operation proves nothing, whatever the offer shows",
  );
  assert.equal(
    world.count("PATCH"),
    9,
    "One PATCH per unknown key, and a new one only after a definite refusal",
  );
});

test("PRICE compares the live price with the observation before any PATCH", async () => {
  const world = sandbox();
  const market = world.open();
  const price = (amount, observed) => ({
    type: "PRICE",
    offerId: "7001",
    price: pln(amount),
    observed,
  });
  const live = () => world.offers.get("7001").sellingMode.price.amount;

  await market.apply("first", price(3100, null));
  assert.deepEqual(
    [live(), world.count("PATCH")],
    ["31.00", 1],
    "A null observation is the first explicit update of a manual price and must be written",
  );
  const original = await market.apply("guarded", price(3200, pln(3100)));
  assert.deepEqual([live(), world.count("PATCH")], ["32.00", 2]);

  for (const stale of [pln(3100), { amountMinor: 3200, currency: "EUR" }]) {
    const key = "stale-" + stale.currency;
    await assert.rejects(
      market.apply(key, price(3300, stale)),
      refused("PRICE_CONFLICT"),
      "Allegro shows 32.00 PLN, the command last saw " +
        JSON.stringify(stale),
    );
    assert.equal(
      await market.result(key),
      null,
      "A refused comparison must not look like a dispatched write",
    );
  }
  assert.deepEqual(
    [live(), world.count("PATCH")],
    ["32.00", 2],
    "The seller's price was patched although it differs from the observation",
  );

  const reads = world.count("GET /sale/product-offers/7001");
  const same = await market.apply("same", price(3200, pln(3000)));
  assert.deepEqual(
    [same.externalOfferId, same.namespace, world.count("PATCH")],
    ["7001", "offers", 2],
    "The offer already shows the target: success comes from the read, with no PATCH",
  );
  assert.ok(
    world.count("GET /sale/product-offers/7001") > reads,
    "Skipping the PATCH is only allowed after reading the offer",
  );
  assert.deepEqual(await market.result("same"), same);

  world.seed("7001", "QA-MUG", {
    sellingMode: { price: { amount: "35.00", currency: "PLN" } },
  });
  assert.deepEqual(
    await market.apply("same", price(3200, pln(3000))),
    same,
    "A replayed key returns its stored result instead of comparing again",
  );
  world.now += 60_000;
  const restarted = world.open();
  assert.deepEqual(
    await restarted.apply("guarded", price(3200, pln(3100))),
    original,
  );
  assert.deepEqual(await restarted.result("guarded"), original);
  await assert.rejects(
    market.apply("same", price(3200, pln(3100))),
    refused("IDEMPOTENCY_CONFLICT"),
    "The observation is part of the action a key stands for",
  );
  assert.deepEqual([live(), world.count("PATCH")], ["35.00", 2]);

  for (const malformed of [
    {},
    "3500 PLN",
    { amountMinor: 0, currency: "PLN" },
    { amountMinor: 35.5, currency: "PLN" },
    { amountMinor: 3500, currency: 985 },
    { amountMinor: 3500, currency: "" },
    { amountMinor: 3500, currency: "pln" },
  ])
    await assert.rejects(
      market.apply("bad-" + JSON.stringify(malformed), price(3600, malformed)),
      (error) => refused("INVALID_FIELD")(error) && error.field === "price",
      "An observation that cannot be compared must not count as a match: " +
        JSON.stringify(malformed),
    );
  assert.equal(world.count("PATCH"), 2);
});

test("a lost PRICE response stays unknown although the offer shows the target", async () => {
  const world = sandbox();
  const market = world.open();
  const action = {
    type: "PRICE",
    offerId: "7001",
    price: pln(3100),
    observed: pln(3000),
  };
  world.write = "lost";
  await assert.rejects(market.apply("p", action), unknown);
  assert.equal(world.offers.get("7001").sellingMode.price.amount, "31.00");
  await assert.rejects(
    market.apply("p", action),
    unknown,
    "The replay now reads the target price and a stale observation. Neither proves who wrote it, so it is no success and no conflict",
  );
  assert.equal(await world.open().result("p"), null);
  assert.equal(world.count("PATCH"), 1, "The lost PATCH was sent again");
});

test("the engine rejects a repricing over a seller edit and settles a matching price without a PATCH", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  cmssy.operator.queue(listingId, "PUBLISH", "publish");
  await connector.sync();
  const set = (amount) =>
    world.seed("9001", world.offers.get("9001").external.id, {
      name: "QA blue mug",
      sellingMode: { price: { amount, currency: "PLN" } },
    });
  set("51.00");
  cmssy.operator.edit(listingId, { price: pln(5200) });
  const { commandId } = cmssy.operator.queue(listingId, "UPDATE_PRICE", "p1");
  const first = await connector.sync();
  assert.deepEqual(
    [first.commands, first.needsOperator],
    [
      [
        {
          commandId,
          operation: "UPDATE_PRICE",
          state: "DONE",
          outcome: "REJECTED",
          reason: "PRICE_CONFLICT",
        },
      ],
      [],
    ],
    "Cmssy last saw 49.00 and Allegro shows 51.00: a definite rejection, no operator reconciliation",
  );
  assert.deepEqual(cmssy.operator.command(commandId).error, {
    code: "REJECTED",
    field: null,
  });
  assert.deepEqual(
    [world.offers.get("9001").sellingMode.price.amount, world.count("PATCH")],
    ["51.00", 0],
  );

  set("52.00");
  cmssy.operator.queue(listingId, "UPDATE_PRICE", "p2");
  const second = await connector.sync();
  assert.equal(second.commands[0].outcome, "SUCCEEDED");
  const { price } = cmssy.operator.listing(listingId);
  assert.deepEqual(
    [price.observed.amountMinor, price.conflict, world.count("PATCH")],
    [5200, false, 0],
    "The offer already shows the approved price: the readback settles the command and nothing is patched",
  );
});

test("seller lookup distinguishes HTTP errors, invalid identity and account mismatch before dispatch", async () => {
  for (const [status, id, message] of [
    [429, SELLER, "Allegro GET /me failed (HTTP 429)"],
    [503, undefined, "Allegro GET /me failed (HTTP 503)"],
    [403, "43", "Allegro GET /me failed (HTTP 403)"],
    [200, undefined, "Allegro GET /me returned no valid seller ID"],
    [200, 42, "Allegro GET /me returned no valid seller ID"],
    [200, "42 ", "Allegro GET /me returned no valid seller ID"],
    [200, "042", "Wrong seller"],
    ["private response", SELLER, "Allegro GET /me failed (HTTP unknown)"],
    [200, "43", "Wrong seller"],
  ]) {
    const world = sandbox();
    const calls = [];
    const market = world.open({
      request: async (method, path) => {
        calls.push([method, path]);
        return { status, data: { id, message: "private response" } };
      },
    });
    await assert.rejects(market.apply("check", create()), (error) => {
      assert.equal(error.message, message);
      assert.equal(error.cause, undefined);
      assert.equal(error.data, undefined);
      return refused(status === 429 ? "RATE_LIMITED" : "SELLER_UNVERIFIED")(
        error,
      );
    });
    assert.deepEqual(
      calls,
      [["GET", "/me"]],
      "An unverified seller must never receive a write",
    );
    assert.equal(
      world.journal.size,
      0,
      "A failed lookup cannot bind the journal",
    );
  }
});

test("a refreshed token hitting the seller rate limit refuses only a fresh write", async (t) => {
  const calls = [];
  const { request } = seller(
    { ALLEGRO_CLIENT_ID: "client", ALLEGRO_CLIENT_SECRET: "hidden" },
    new Map([
      [
        "auth-client",
        { access: "old", refresh: "refresh", until: Date.now() + 3600000 },
      ],
    ]),
  );
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    calls.push([opts.method, new URL(url).pathname]);
    if (url.endsWith("/token"))
      return Response.json({
        access_token: "fresh",
        refresh_token: "new",
        expires_in: 3600,
      });
    if (opts.headers.authorization === "Bearer old")
      return Response.json({}, { status: 401 });
    return Response.json({}, { status: 429, headers: { "retry-after": "19" } });
  });
  const world = sandbox();
  await assert.rejects(
    world.open({ request }).apply("key", create()),
    (error) => {
      assert.equal(error.retryAfterSeconds, 19);
      assert.equal(error.message, "Allegro GET /me failed (HTTP 429)");
      return refused("RATE_LIMITED")(error);
    },
  );
  assert.deepEqual(calls, [
    ["GET", "/me"],
    ["POST", "/auth/oauth/token"],
    ["GET", "/me"],
  ]);
  assert.equal(world.journal.size, 0);
});

test("a failed seller check cannot refuse or change an earlier write", async () => {
  for (const mode of ["lost", "garbled", "accepted", "sync"]) {
    const world = sandbox();
    if (mode === "accepted") world.retryAfter = 120;
    world.write = mode;
    const first = world.open().apply("prior", create());
    if (mode === "sync") await first;
    else await assert.rejects(first, unknown);
    const before = structuredClone(world.journal);
    const calls = [];
    const market = world.open({
      request: async (method, path) => {
        calls.push([method, path]);
        return { status: 429, retryAfter: 20 };
      },
    });
    const verify = (error) => {
      assert.equal(
        error instanceof MarketplaceError,
        false,
        "A replay must not turn a previous write into a refusal",
      );
      assert.equal(error.message, "Allegro GET /me failed (HTTP 429)");
      return true;
    };
    await assert.rejects(market.apply("prior", create()), verify);
    await assert.rejects(market.result("prior"), verify);
    assert.deepEqual(calls, [
      ["GET", "/me"],
      ["GET", "/me"],
    ]);
    assert.deepEqual(world.journal, before);
  }
});

test("another seller cannot read, write or replay", async () => {
  const world = sandbox();
  const market = world.open();
  world.write = "lost";
  await assert.rejects(market.apply("k1", create()), unknown);
  world.me = "43";
  await assert.rejects(market.apply("k2", create()), /Wrong seller/);
  await assert.rejects(market.result("k1"), /Wrong seller/);
  await assert.rejects(market.offer("7001"), /Wrong seller/);
  await assert.rejects(market.offers(), /Wrong seller/);
  const other = world.open({ sellerId: "43" });
  await assert.rejects(
    other.apply("k1", create()),
    /another Allegro seller/,
    "The journal was written for seller 42: seller 43 would post the offer again",
  );
  await assert.rejects(other.result("k1"), /another Allegro seller/);
  assert.equal(world.count("POST"), 1);
  assert.deepEqual(
    world.calls.filter((call) => !call.endsWith("/me")),
    ["POST /sale/product-offers"],
  );
  world.me = SELLER;
  assert.equal((await market.result("k1")).externalOfferId, "9001");
});

test("two adapters on one journal take turns", async () => {
  const world = sandbox();
  const [first, second] = await Promise.all([
    world.open().apply("k1", create()),
    world.open().apply("k1", create()),
  ]);
  assert.deepEqual(first, second);
  assert.equal(
    world.count("POST"),
    1,
    "Both saw an empty journal and both posted",
  );

  const shared = sandbox();
  const as = (id) => async (method, path) =>
    path === "/me"
      ? { status: 200, data: { id } }
      : shared.request(method, path);
  const [mine, theirs] = await Promise.allSettled([
    shared.open({ request: as("42") }).offer("7001"),
    shared.open({ request: as("43"), sellerId: "43" }).offer("7001"),
  ]);
  assert.equal(mine.value?.id, "7001");
  assert.match(
    String(theirs.reason),
    /another Allegro seller/,
    "Both found the journal unbound and both bound it: two sellers now share one journal",
  );
});

test("an overlap of imported and created offers is listed once, a clash is refused", async () => {
  const world = sandbox();
  await world.open().apply("k1", create());
  const marker = world.bodies[0].external.id;
  const withImported = (...extra) =>
    world.open({
      profile: { ...profile(), imported: [...profile().imported, ...extra] },
    });
  assert.deepEqual(
    (await withImported({ id: "9001", externalId: marker }).offers()).items.map(
      (o) => o.id,
    ),
    ["7001", "9001"],
  );
  await assert.rejects(
    withImported({ id: "9001", externalId: "OTHER" }).offers(),
    /two markers/,
  );
  await assert.rejects(
    withImported({ id: "7002", externalId: marker }).offer("9001"),
    /share one marker/,
  );
  world.write = "lost";
  await assert.rejects(world.open().apply("k2", create()), unknown);
  assert.equal(
    await withImported({ id: "9002", externalId: "OTHER" }).result("k2"),
    null,
    "Offer 9002 is imported under another marker: confirming it would list it twice",
  );
  assert.equal((await world.open().result("k2")).externalOfferId, "9002");
});

test("a journal holds at most 50 created offers", async () => {
  const world = sandbox();
  const market = world.open();
  for (let n = 0; n < 50; n++) await market.apply("k" + n, create());
  await assert.rejects(market.apply("k50", create()), refused("UNSUPPORTED"));
  assert.equal(world.count("POST"), 50);
  assert.equal((await market.offers({ limit: 100 })).items.length, 51);
});

test("a write the client held back can be sent again", async () => {
  const world = sandbox();
  let held = true;
  const market = world.open({
    request: async (method, path, body) => {
      if (method === "POST" && held)
        throw Object.assign(new Error("The token is not verified"), {
          code: "SELLER_UNVERIFIED",
        });
      return world.request(method, path, body);
    },
  });
  await assert.rejects(
    market.apply("k1", create()),
    refused("SELLER_UNVERIFIED"),
  );
  assert.equal(await market.result("k1"), null);
  held = false;
  assert.equal(
    (await market.apply("k1", create())).externalOfferId,
    "9001",
    "Nothing left the process, so the key must not stay unknown forever",
  );
});

test("sales pass the whole pool of the callback through", async () => {
  const world = sandbox();
  const rows = [
    { id: "s1", offerId: "7001" },
    { id: "s2", offerId: "8000" },
  ];
  const market = world.open({ sales: async () => rows });
  assert.deepEqual(
    await market.sales(),
    rows,
    "A hidden sale of a sibling offer would read as reconciled stock",
  );
  assert.deepEqual(await market.sales("7001"), [rows[0]]);
  assert.deepEqual(await market.sale("s1"), rows[0]);
  assert.deepEqual(await market.sale("s2"), rows[1]);
  await assert.rejects(
    world.open({ sales: async () => [{ id: "s3" }] }).sales(),
    /every sale/,
  );
  await assert.rejects(
    world.open().sales(),
    /No sales callback/,
    "An empty list would tell the engine every sale is reconciled",
  );
});

async function engineListing() {
  const world = sandbox();
  const tick = tickingClock(new Date(0).toISOString());
  const clock = () => new Date(tick().getTime() + world.now);
  const cmssy = createFakeCmssy({
    workspaceId: WORKSPACE,
    accountId: ACCOUNT,
    clock,
  });
  const entries = new Map();
  const journal = {
    get: (key) => entries.get(key),
    put: (key, entry) => entries.set(key, entry),
    entries: () => [...entries],
  };
  const restart = () =>
    createConnector({
      cmssy,
      marketplace: world.open({
        journal,
        clock,
        request: (...args) => world.request(...args),
      }),
      journal,
      config: { workspaceId: WORKSPACE, accountId: ACCOUNT },
      clock,
    });
  const connector = restart();
  await connector.sync();
  cmssy.operator.requestSchema("257933");
  await connector.sync();
  const listingId = cmssy.operator.createListing({
    sku: "MUG-1",
    title: "QA blue mug",
    categoryId: "257933",
    values: [],
    price: pln(4900),
  });
  return { world, cmssy, connector, listingId, restart, entries };
}

test("accepted writes survive a restart and two 120s waits without a second POST", async () => {
  const { world, cmssy, connector, listingId, restart } = await engineListing();
  world.write = "accepted";
  world.retryAfter = 120;
  world.pending = 1;
  world.createdAt = new Date(world.now + 40000).toISOString();
  const wire = [];
  cmssy.execute = async (document, variables) => {
    wire.push({ document, variables });
    return {
      listing: { reportCommand: await cmssy.listings.reportCommand(variables) },
    };
  };
  cmssy.operator.queue(listingId, "PUBLISH", "slow");
  const first = await connector.sync();
  assert.equal(first.commands[0].state, "APPLYING");
  assert.deepEqual(first.needsOperator, []);
  const resumed = restart();
  const soldBeforeReport = world.now + 60000;
  const polls = () => world.count("GET /sale/product-offers/9001/operations");
  assert.deepEqual((await resumed.sync()).commands, []);
  assert.equal(polls(), 0);
  world.now += 120000;
  assert.equal((await resumed.sync()).commands[0].state, "APPLYING");
  assert.equal(polls(), 1);
  world.now += 120000;
  const last = await resumed.sync();
  assert.equal(last.commands[0].outcome, "SUCCEEDED");
  assert.equal(last.commands[0].commandId, first.commands[0].commandId);
  assert.equal(polls(), 2);
  assert.equal(wire.length, 1);
  assert.match(wire[0].document, /offerCreatedAt:\s*\$offerCreatedAt/);
  assert.equal(
    Date.parse(wire[0].variables.offerCreatedAt),
    Date.parse(world.createdAt),
  );
  assert.equal(
    cmssy.operator.listing(listingId).bindings[0].validFrom,
    Date.parse(world.createdAt) + 1000,
  );
  assert.ok(
    cmssy.operator.listing(listingId).bindings[0].validFrom <= soldBeforeReport,
  );
  assert.equal(world.count("POST"), 1);
});

test("an accepted write beyond the lease margin needs an operator", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  world.write = "accepted";
  world.retryAfter = 290;
  cmssy.operator.queue(listingId, "PUBLISH", "too-slow");
  const first = await connector.sync();
  assert.equal(first.commands[0].state, "UNKNOWN");
  assert.equal(first.needsOperator.length, 1);
  assert.equal(world.count("POST"), 1);
  assert.equal(world.count("GET /sale/product-offers/9001/operations"), 0);
});

test("a rate limit on the first seller lookup rejects publication without manual reconciliation", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  const request = world.request;
  let limited = true;
  world.request = async (method, path, ...args) => {
    if (path === "/me" && limited) {
      limited = false;
      return { status: 429, retryAfter: 19 };
    }
    return request(method, path, ...args);
  };
  cmssy.operator.queue(listingId, "PUBLISH", "limited");
  const { commands, needsOperator } = await connector.sync();
  assert.equal(commands.length, 1);
  assert.equal(commands[0].outcome, "REJECTED");
  const rejected = cmssy.operator.command(commands[0].commandId);
  assert.equal(rejected.error.code, "RATE_LIMITED");
  assert.ok(rejected.retryAfter);
  assert.deepEqual(needsOperator, []);
  assert.equal(world.count("POST"), 0);
});

test("the engine publishes, reprices and ends through the adapter", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  world.write = "lost";
  cmssy.operator.queue(listingId, "PUBLISH", "publish");
  const published = await connector.sync();
  assert.deepEqual(
    published.commands.map(({ operation, state, outcome }) => [
      operation,
      state,
      outcome,
    ]),
    [["PUBLISH", "DONE", "SUCCEEDED"]],
    "The engine asks result(key) after the lost response and gets the reconciled offer",
  );
  assert.deepEqual(
    cmssy.operator
      .listing(listingId)
      .bindings.map((b) => [b.namespace, b.externalOfferId]),
    [["offers", "9001"]],
  );
  cmssy.operator.edit(listingId, { price: pln(5200) });
  cmssy.operator.queue(listingId, "UPDATE_PRICE", "price");
  await connector.sync();
  assert.deepEqual(
    cmssy.operator.listing(listingId).price.observed.amountMinor,
    5200,
  );
  cmssy.operator.queue(listingId, "END", "end");
  const ended = await connector.sync();
  assert.equal(ended.commands[0].outcome, "SUCCEEDED");
  assert.deepEqual(ended.needsOperator, []);
  assert.equal(world.offers.get("9001").publication.status, "ENDED");
  assert.equal(world.count("POST"), 1);
  assert.equal(world.count("PATCH"), 2);
});

test("ready checkout uses the verified offer marker and the template SKU", async () => {
  const { sample, config } = await import("./fixture.js");
  const w = sandbox();
  const form = sample();
  form.lineItems[0].offer.id = "7001";
  const row = { id: form.id, offerId: "7001" };
  const market = w.open({
    taxSettings: config,
    sales: async () => [row],
    request: async (method, path) =>
      path === "/order/checkout-forms/" + form.id
        ? { status: 200, data: form }
        : w.request(method, path),
  });
  const doc = await market.documentForSale(await market.sale(form.id));
  assert.equal(doc.source.account, SELLER);
  assert.equal(doc.lines[0].sku, "MUG-1");
  assert.deepEqual(doc.lines[0].offer, {
    namespace: "offers",
    externalOfferId: "7001",
  });
  await assert.rejects(
    market.documentForSale({ ...row, offerId: "999" }),
    /checkout/,
  );
  form.lineItems[0].offer.external.id = "OTHER";
  await assert.rejects(market.documentForSale(row), /does not match/);
  form.status = "CANCELLED";
  await assert.rejects(market.documentForSale(row), /not ready/);
});

test("incomplete category snapshots fail before any announcement", () => {
  const w = sandbox();
  for (const bad of [
    { categories: [] },
    { schemas: {} },
    { schemas: { 257933: { version: "other" } } },
  ])
    assert.throws(
      () => w.open({ profile: { ...profile(), ...bad } }),
      /category snapshot/,
    );
});

test("the last fixture slot stays reserved while a lost create is unresolved", async () => {
  const w = sandbox();
  const market = w.open();
  for (let i = 0; i < 49; i++) await market.apply("ok-" + i, create());
  w.write = "lost";
  await assert.rejects(market.apply("last", create()), unknown);
  await assert.rejects(
    w.open().apply("overflow", create()),
    refused("UNSUPPORTED"),
  );
  assert.equal((await w.open().result("last")).externalOfferId, "9050");
  assert.equal(w.count("POST"), 50);
});

test("an existing offer whose marker is its SKU can still be attributed", async () => {
  const { sample, config } = await import("./fixture.js");
  const form = sample();
  const w = sandbox();
  const m = w.open({
    profile: {
      ...profile(),
      sku: "QA-MUG",
      imported: [{ id: "4001", externalId: "QA-MUG" }],
    },
    request: async (method, path) =>
      path === "/order/checkout-forms/" + form.id
        ? { status: 200, data: form }
        : w.request(method, path),
    taxSettings: config,
  });
  const doc = await m.documentForSale({ id: form.id, offerId: "4001" });
  assert.equal(doc.lines[0].sku, "QA-MUG");
});

test("the transport rechecks the deadline after seller verification", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  let writes = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (init.method === "POST") writes++;
    now += 1000;
    return Response.json({ id: SELLER });
  });
  let access = "first-bearer";
  const { request } = seller(
    { ALLEGRO_CLIENT_ID: "client", ALLEGRO_CLIENT_SECRET: "hidden" },
    { get: () => ({ access, refresh: "refresh", until: now + 3600000 }) },
  );
  await request("GET", "/me");
  access = "fresh-bearer";
  await assert.rejects(
    request(
      "POST",
      "/sale/product-offers",
      {},
      { sellerId: SELLER, deadlineMs: now + 500 },
    ),
    { code: "DEADLINE_EXCEEDED" },
  );
  assert.equal(writes, 0);
});

test("a second login on a shared transport cannot redirect another adapter", async (t) => {
  const store = new Map();
  const login = (access) =>
    store.set("auth-client", {
      access,
      refresh: "refresh",
      until: Date.now() + 3600000,
    });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(new URL(url).pathname);
    return Response.json({
      id: init.headers.authorization.endsWith("first") ? SELLER : "43",
    });
  });
  const { request } = seller(
    { ALLEGRO_CLIENT_ID: "client", ALLEGRO_CLIENT_SECRET: "hidden" },
    store,
  );
  login("first");
  await request("GET", "/me");
  login("second");
  await request("GET", "/me");
  const opt = { sellerId: SELLER };
  await assert.rejects(request("POST", "/sale/product-offers", {}, opt), {
    code: "SELLER_UNVERIFIED",
  });
  await assert.rejects(request("GET", "/sale/offers", undefined, opt), {
    code: "SELLER_UNVERIFIED",
  });
  assert.ok(calls.every((path) => path === "/me"));
});

test("a restart cannot change the SKU of created or imported offers", async () => {
  const w = sandbox();
  await w.open().apply("first", create());
  const changed = (patch) => w.open({ profile: { ...profile(), ...patch } });
  await assert.rejects(changed({ sku: "NEW" }).offer("9001"), /SKU/);
  await assert.rejects(
    changed({
      imported: [{ id: "7001", externalId: "QA-MUG", sku: "NEW" }],
    }).offer("7001"),
    /SKU/,
  );
  await assert.rejects(
    changed({
      imported: [
        { id: "9001", externalId: w.bodies[0].external.id, sku: "NEW" },
      ],
    }).offer("9001"),
    /SKU/,
  );
  assert.equal((await w.open().offer("9001")).sku, "MUG-1");
});

test("a definitive rejection releases its reserved slot", async () => {
  const w = sandbox();
  const market = w.open();
  for (let i = 0; i < 49; i++) await market.apply("ok-" + i, create());
  w.write = 422;
  await assert.rejects(market.apply("invalid", create()), refused("REJECTED"));
  assert.equal(
    (await w.open().apply("fixed", create())).externalOfferId,
    "9050",
  );
});

test("late receipt processing stops at the deadline even when seller lookup is down", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  world.write = "accepted";
  cmssy.operator.queue(listingId, "PUBLISH", "expired");
  assert.equal((await connector.sync()).commands[0].state, "APPLYING");
  world.now += 320000;
  world.request = async () => {
    throw Error("offline");
  };
  const last = await connector.sync();
  assert.equal(last.commands[0].state, "UNKNOWN");
  assert.equal(last.needsOperator.length, 1);
  assert.equal(world.count("POST"), 1);
});

test("overlapping syncs sharing the journal report the async result only once", async () => {
  const { world, cmssy, connector, listingId, restart } = await engineListing();
  world.write = "accepted";
  world.pending = 0;
  cmssy.operator.queue(listingId, "PUBLISH", "overlap");
  assert.equal((await connector.sync()).commands[0].state, "APPLYING");
  world.now += 120000;
  const runs = await Promise.all([connector.sync(), restart().sync()]);
  assert.deepEqual(
    runs.flatMap((r) => r.commands.map((c) => c.outcome)),
    ["SUCCEEDED"],
  );
  assert.deepEqual((await connector.sync()).needsOperator, []);
  assert.equal(world.count("POST"), 1);
});

test("an already due accepted operation continues on the next sync", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  world.write = "accepted";
  world.pending = 6;
  world.retryAfter = 0;
  cmssy.operator.queue(listingId, "PUBLISH", "due");
  assert.equal((await connector.sync()).commands[0].state, "APPLYING");
  assert.equal((await connector.sync()).commands[0].outcome, "SUCCEEDED");
  assert.equal(world.count("POST"), 1);
});

test("a restart after only the adapter saved the receipt respects the deadline", async () => {
  const { world, cmssy, connector, listingId, entries, restart } =
    await engineListing();
  world.write = "accepted";
  cmssy.operator.queue(listingId, "PUBLISH", "crash");
  assert.equal((await connector.sync()).commands[0].state, "APPLYING");
  const pending = [...entries.values()].find((e) => e.state === "APPLYING");
  assert.ok(pending.retryAt);
  delete pending.retryAt;
  world.now += 275000;
  world.request = async () => {
    throw Error("offline");
  };
  const last = await restart().sync();
  assert.equal(last.commands[0].state, "UNKNOWN");
  assert.equal(last.needsOperator.length, 1);
  assert.equal(world.count("POST"), 1);
});

test("an imprecise date is omitted from the offer creation evidence", async () => {
  const { world, cmssy, connector, listingId } = await engineListing();
  world.createdAt = "2026-12-01";
  cmssy.operator.queue(listingId, "PUBLISH", "bad-date");
  const result = await connector.sync();
  assert.equal(result.commands[0].outcome, "SUCCEEDED");
  assert.equal(cmssy.operator.listing(listingId).bindings.length, 1);
});
