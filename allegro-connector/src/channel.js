import { setTimeout as delay } from "node:timers/promises";
import { digest } from "../../channel-connector/src/config.mjs";
import {
  creationTime,
  MarketplaceError,
} from "../../channel-connector/src/marketplace.mjs";
import { channelSale, minor } from "./sale.js";

const NAMESPACE = "offers";
const OFFERS = "/sale/product-offers";
const OPERATION =
  /^\/sale\/product-offers\/(\d+)\/operations\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const REFUSED = new Set([400, 401, 403, 404, 409, 422, 429]);
const TITLE_MAX = 75;
const ATTEMPTS = 3;
const PAUSE_MS = 5000;
const WAIT_MAX_MS = 20_000;
const MAX_IMPORTED = 50;
const MAX_CREATED = 50;
const ID = /^[a-f0-9]{24}$/;
const QUEUES = new WeakMap();

function inTurn(journal, task) {
  const run = (QUEUES.get(journal) ?? Promise.resolve()).then(task);
  QUEUES.set(
    journal,
    run.catch(() => {}),
  );
  return run;
}

const refuse = (code, detail) => {
  throw new MarketplaceError(code, detail);
};
const need = (ok, message) => {
  if (!ok) throw new Error(message);
};
const offerId = (value) =>
  typeof value === "string" && /^\d+$/.test(value) ? value : null;
const text = (value) => typeof value === "string" && value.trim() !== "";
const until = (deadlineMs) => {
  need(
    deadlineMs === undefined || Number.isSafeInteger(deadlineMs),
    "deadlineMs must be an epoch in milliseconds",
  );
  return deadlineMs ?? Infinity;
};
const isPrice = (price) =>
  Number.isSafeInteger(price?.amountMinor) &&
  price.amountMinor > 0 &&
  price.amountMinor <= 2147483647 &&
  price.currency === "PLN";
const isMoney = (value) =>
  Number.isSafeInteger(value?.amountMinor) &&
  value.amountMinor > 0 &&
  typeof value.currency === "string" &&
  /^[A-Z]{3}$/.test(value.currency);
const money = ({ amountMinor }) => ({
  amount:
    Math.floor(amountMinor / 100) +
    "." +
    String(amountMinor % 100).padStart(2, "0"),
  currency: "PLN",
});

function facts(data) {
  const quantity = data.stock?.available;
  need(
    typeof data.name === "string" &&
      typeof data.publication?.status === "string" &&
      Number.isSafeInteger(quantity) &&
      quantity >= 0,
    "Malformed Allegro offer",
  );
  return {
    name: data.name,
    price: minor(data.sellingMode?.price),
    quantity,
    status: data.publication.status,
    product:
      data.productSet?.length === 1
        ? (data.productSet[0].product?.id ?? null)
        : null,
    // The Sandbox serializes whole seconds with a zero millisecond suffix.
    createdAt: creationTime(data.createdAt)
      ? data.createdAt.replace(/\.000Z$/, "Z")
      : null,
    updatedAt: data.updatedAt ?? null,
  };
}

function readProfile(profile) {
  const {
    titlePrefix,
    sku,
    initialQuantity,
    categories,
    schemas,
    template,
    imported = [],
  } = structuredClone(profile ?? {});
  need(
    text(titlePrefix) &&
      text(sku) &&
      Array.isArray(categories) &&
      schemas &&
      typeof schemas === "object",
    "The profile needs titlePrefix, sku, categories and schemas",
  );
  need(
    Number.isSafeInteger(initialQuantity) && initialQuantity >= 1,
    "The profile needs initialQuantity, the stock of a new offer",
  );
  need(
    typeof template?.categoryId === "string" &&
      template.productSet?.length === 1 &&
      typeof template.productSet[0]?.product?.id === "string" &&
      template.delivery &&
      template.location &&
      Array.isArray(template.parameters),
    "The profile needs one complete offer template",
  );
  need(
    categories.some((row) => row?.id === template.categoryId) &&
      categories.every(
        (row) =>
          text(row?.id) &&
          text(row.schemaVersion) &&
          Object.hasOwn(schemas, row.id) &&
          schemas[row.id]?.version === row.schemaVersion &&
          Array.isArray(schemas[row.id].schema?.fields),
      ),
    "Incomplete category snapshot",
  );
  need(
    Array.isArray(imported) &&
      imported.length <= MAX_IMPORTED &&
      imported.every(
        (offer) =>
          offerId(offer?.id) &&
          text(offer.externalId) &&
          (offer.sku === undefined || text(offer.sku)),
      ) &&
      ["id", "externalId"].every(
        (field) =>
          new Set(imported.map((offer) => offer[field])).size ===
          imported.length,
      ),
    "Imported offers need a unique id, a unique externalId and an optional sku",
  );
  return {
    titlePrefix,
    sku,
    initialQuantity,
    categories,
    schemas,
    template,
    imported,
  };
}

/**
 * Allegro Sandbox marketplace for the channel-connector engine
 * (`createConnector({ marketplace })`). It serves one fixed offer template and
 * touches only the offers named in `profile.imported` plus the offers it
 * created itself.
 *
 * createAllegroMarketplace({
 *   request,        // seller(env, store).request from ./api.js
 *   journal,        // durable { get(key), put(key, entry) }, the engine journal fits
 *   environment,    // must be "sandbox"
 *   sellerId,       // Allegro seller id, checked against GET /me on every call
 *   workspaceId,    // Cmssy workspace id, 24 hex characters
 *   accountId,      // Cmssy marketplace account id, 24 hex characters
 *   profile: {
 *     titlePrefix,  // every offer title must start with it
 *     sku,          // Cmssy SKU of the template product, shown on every offer
 *     initialQuantity, // stock of a new offer, at least 1
 *     categories,   // [{ id, name, parentId, schemaVersion }]
 *     schemas,      // { [categoryId]: { version, schema } }
 *     template,     // { categoryId, productSet: [{ product: { id } }],
 *                   //   delivery, location, parameters } from the QA fixture
 *     imported,     // [{ id, externalId, sku? }] existing offers allowed here
 *   },
 *   sales,          // optional async () => every engine sale row of the seller,
 *                   // other offers included: a missing row reads as reconciled
 *   allowIncrease,  // optional async ({ offerId, from, to }) => true once the
 *                   // caller proved nothing else sells the offer
 *   clock,          // () => Date
 *   wait,           // async (ms) => void
 *   waitBudgetMs,   // longest total sleep of one apply() or result(),
 *                   // 20000 by default and at most
 * })
 *
 * Returns the engine interface:
 *   identity() => { marketplace: "allegro", account: sellerId, namespace: "offers" }
 *   categories() => Promise<Category[]>
 *   schema(categoryId) => Promise<{ version, schema } | null>
 *   offer(offerId) => Promise<{ id, title, sku, state, price, quantity, version } | null>
 *   offers({ after, limit }) => Promise<{ items, next }>
 *   sale(saleId) => Promise<Sale | null>
 *   sales(offerId?) => Promise<Sale[]>
 *   apply(key, action, { deadlineMs }?) => Promise<{ externalOfferId, namespace, at }>
 *   result(key, { deadlineMs }?) => Promise<{ externalOfferId, namespace, at } | null>
 *
 * apply() takes CREATE (priced only), PRICE, CONTENT (title only), STATE ENDED
 * and QUANTITY. It throws MarketplaceError when nothing was written and a plain
 * Error when the outcome is unknown. A write is sent at most once per key.
 * result() only reads. Both report success only after reading the offer back in
 * its final state. `deadlineMs` is an absolute epoch: no write starts and no
 * sleep ends after it.
 *
 * PRICE reads the offer first. A price already at the target is stored as done
 * with no PATCH. With `observed` set, another live price or currency is refused
 * as PRICE_CONFLICT. `observed: null` writes unguarded. The GET and the PATCH
 * are separate calls, so a seller edit between them is overwritten.
 *
 * An unanswered CREATE is found again by its unique marker. A PATCH that
 * Allegro did not acknowledge for this offer stays unknown: a matching read
 * would not prove who wrote it. For a validated 202 receipt pendingUntil(key)
 * exposes the next read time, even across restarts.
 *
 * `sku` in the views is the profile SKU. The marker in `external.id` only
 * proves which offers belong here. At most 50 distinct create keys per journal, including unresolved attempts.
 * Calls sharing one journal object run one at a time, so the callbacks must not
 * call the adapter.
 *
 * `version` is a digest of the last read, compared right before a QUANTITY
 * write. Allegro offers no compare-and-set, so a sale can still land between
 * that read and the write. An increase therefore needs `allowIncrease`.
 */
export function createAllegroMarketplace({
  request: transport,
  journal,
  environment,
  sellerId,
  workspaceId,
  accountId,
  profile,
  sales,
  taxSettings,
  allowIncrease,
  clock = () => new Date(),
  wait = delay,
  waitBudgetMs = WAIT_MAX_MS,
}) {
  need(environment === "sandbox", "Allegro offers are limited to the Sandbox");
  need(
    typeof transport === "function" &&
      typeof journal?.get === "function" &&
      typeof journal.put === "function",
    "Pass the sandbox request function and a durable journal",
  );
  need(
    offerId(sellerId) && ID.test(workspaceId ?? "") && ID.test(accountId ?? ""),
    "Pass sellerId, workspaceId and accountId",
  );
  need(
    Number.isSafeInteger(waitBudgetMs) &&
      waitBudgetMs >= 0 &&
      waitBudgetMs <= WAIT_MAX_MS,
    "waitBudgetMs is at most " + WAIT_MAX_MS,
  );
  const {
    titlePrefix,
    sku,
    initialQuantity,
    categories,
    schemas,
    template,
    imported,
  } = readProfile(profile);
  const request = (method, path, body, deadlineMs) =>
    transport(method, path, body, { sellerId, deadlineMs });
  const productId = template.productSet[0].product.id;
  const keyOf = (...parts) =>
    ["allegro", sellerId, workspaceId, accountId, ...parts].join("/");
  const sellerKey = ["allegro", workspaceId, accountId, "seller"].join("/");
  const createdKey = keyOf("created");
  const now = () => clock().getTime();
  const save = (key, entry) => {
    journal.put(key, entry);
    return entry;
  };
  const created = () => journal.get(createdKey)?.offers ?? {};
  function allowlist() {
    const list = new Map(
      imported.map((offer) => [
        offer.id,
        { externalId: offer.externalId, sku: offer.sku ?? sku },
      ]),
    );
    for (const [id, marker] of Object.entries(created())) {
      need(
        !list.has(id) || list.get(id).externalId === marker,
        "Offer " + id + " is listed with two markers",
      );
      need(
        !list.has(id) || list.get(id).sku === sku,
        "Conflicting SKU for a created offer",
      );
      list.set(id, list.get(id) ?? { externalId: marker, sku });
    }
    need(
      new Set([...list.values()].map((offer) => offer.externalId)).size ===
        list.size,
      "Two allowed offers share one marker",
    );
    return list;
  }

  async function verifySeller(applyKey) {
    const bound = journal.get(sellerKey);
    need(
      !bound || bound.sellerId === sellerId,
      "The journal belongs to another Allegro seller",
    );
    const me = await request("GET", "/me");
    const id = offerId(me.data?.id);
    if (me.status !== 200 || id !== sellerId) {
      const status = Number.isInteger(me.status) ? me.status : "unknown";
      const message =
        me.status !== 200
          ? `Allegro GET /me failed (HTTP ${status})`
          : id
            ? "Wrong seller"
            : "Allegro GET /me returned no valid seller ID";
      // We can rule out a write for this attempt only. Never reject a prior
      // dispatch just because its replay could not verify the seller.
      if (applyKey) {
        const previous = journal.get(applyKey);
        if (previous == null || previous.state === "REFUSED") {
          const error =
            status === 429
              ? new MarketplaceError("RATE_LIMITED", {
                  retryAfterSeconds: me.retryAfter ?? undefined,
                })
              : new MarketplaceError("SELLER_UNVERIFIED");
          error.message = message;
          throw error;
        }
      }
      throw new Error(message);
    }
    need(
      !bound?.sku || (bound.sku === sku && bound.productId === productId),
      "The journal belongs to another SKU or product",
    );
    if (!bound?.sku) journal.put(sellerKey, { sellerId, sku, productId });
    for (const offer of imported) {
      const key = keyOf("sku", offer.id);
      const previous = journal.get(key);
      const assigned = offer.sku ?? sku;
      need(
        !previous || previous.sku === assigned,
        "Imported offer SKU changed",
      );
      need(
        !created()[offer.id] || assigned === sku,
        "Conflicting SKU for a created offer",
      );
      if (!previous) journal.put(key, { sku: assigned });
    }
  }

  async function peek(id, externalId) {
    const res = await request("GET", OFFERS + "/" + id);
    if (res.status === 404) return null;
    need(
      res.status === 200,
      "Allegro answered " + res.status + " for an offer",
    );
    const seen =
      res.data?.id === id && res.data.external?.id === externalId
        ? facts(res.data)
        : null;
    return seen?.product === productId && seen.name.startsWith(titlePrefix)
      ? seen
      : false;
  }

  async function read(id, externalId) {
    const seen = await peek(id, externalId);
    need(seen !== false, "Offer " + id + " is not the allowed offer");
    return seen;
  }

  async function lookup(id, known = allowlist().get(id)) {
    const seen = known ? await read(id, known.externalId) : null;
    return (
      seen && {
        id,
        title: seen.name,
        sku: known.sku,
        state: seen.status,
        price: { amountMinor: seen.price, currency: "PLN" },
        quantity: seen.quantity,
        ...(seen.createdAt && { createdAt: seen.createdAt }),
        version: digest([id, seen.quantity, seen.status, seen.updatedAt]),
      }
    );
  }

  async function offers({ after = null, limit = 100 } = {}) {
    await verifySeller();
    const ids = [...allowlist().keys()].sort();
    need(
      (after === null || ids.includes(after)) &&
        Number.isInteger(limit) &&
        limit >= 1 &&
        limit <= 100,
      "Unknown offer cursor or page size",
    );
    const start = after === null ? 0 : ids.indexOf(after) + 1;
    const page = ids.slice(start, start + limit);
    const items = [];
    for (const id of page) {
      const seen = await lookup(id);
      need(seen, "Allowed offer " + id + " is missing");
      if (seen.state !== "ENDED") items.push(seen);
    }
    return { items, next: start + limit < ids.length ? page.at(-1) : null };
  }

  async function sold(id) {
    need(typeof sales === "function", "No sales callback is configured");
    await verifySeller();
    const rows = await sales();
    need(
      Array.isArray(rows) &&
        rows.every((sale) => text(sale?.id) && text(sale.offerId)),
      "The sales callback must return every sale with its id and offerId",
    );
    return id === undefined ? rows : rows.filter((sale) => sale.offerId === id);
  }

  async function documentForSale({ id, offerId }) {
    need(
      typeof id === "string" && /^[a-zA-Z0-9-]+$/.test(id),
      "Invalid checkout ID",
    );
    await verifySeller();
    const { status, data } = await request(
      "GET",
      "/order/checkout-forms/" + id,
    );
    need(
      status === 200 &&
        data?.id === id &&
        data.lineItems?.some((item) => item.offer?.id === offerId),
      "Unexpected checkout or offer",
    );
    const links = Array.from(allowlist(), ([offerId, link]) => ({
      offerId,
      sku: link.sku,
      ...(link.sku !== link.externalId && { externalId: link.externalId }),
    }));
    return channelSale(data, sellerId, taxSettings, links, NAMESPACE);
  }

  function checkContent({ title, description, media, values, categoryId }) {
    if (
      typeof title !== "string" ||
      !title.startsWith(titlePrefix) ||
      title !== title.trim() ||
      title.length > TITLE_MAX
    )
      refuse("INVALID_FIELD", { field: "title" });
    if (categoryId !== template.categoryId)
      refuse("INVALID_FIELD", { field: "categoryId" });
    if (description || media?.length || values?.length) refuse("UNSUPPORTED");
  }

  function createStep(offer, marker) {
    if (!isPrice(offer.price)) refuse("INVALID_FIELD", { field: "price" });
    if (offer.sku != null && offer.sku !== sku)
      refuse("INVALID_FIELD", { field: "sku" });
    checkContent(offer);

    return {
      method: "POST",
      path: OFFERS,
      offerId: null,
      externalId: marker,
      body: {
        name: offer.title,
        external: { id: marker },
        productSet: template.productSet,
        sellingMode: { format: "BUY_NOW", price: money(offer.price) },
        stock: { available: initialQuantity, unit: "UNIT" },
        publication: { status: "ACTIVE" },
        delivery: template.delivery,
        location: template.location,
        parameters: template.parameters,
      },
      expect: {
        name: offer.title,
        price: offer.price.amountMinor,
        product: productId,
        status: "ACTIVE",
      },
    };
  }

  async function patchStep(action) {
    const { type, offerId: id } = action;
    const known = allowlist().get(id);
    const current = await lookup(id, known);
    if (!current) refuse("NOT_FOUND");
    if (current.state !== "ACTIVE")
      refuse(current.state === "ENDED" ? "ENDED" : "UNSUPPORTED");
    const step = (body, expect, method = "PATCH") => ({
      method,
      path: OFFERS + "/" + id,
      offerId: id,
      externalId: known.externalId,
      body,
      expect,
    });
    if (type === "PRICE") {
      const { price, observed = null } = action;
      if (!isPrice(price) || (observed !== null && !isMoney(observed)))
        refuse("INVALID_FIELD", { field: "price" });
      const expect = { price: price.amountMinor };
      if (current.price.amountMinor === price.amountMinor)
        return step(null, expect, null);
      if (
        observed !== null &&
        (observed.amountMinor !== current.price.amountMinor ||
          observed.currency !== current.price.currency)
      )
        refuse("PRICE_CONFLICT");
      return step({ sellingMode: { price: money(price) } }, expect);
    }
    if (type === "CONTENT") {
      checkContent(action.content ?? {});
      return step(
        { name: action.content.title },
        { name: action.content.title },
      );
    }
    if (type === "STATE" && action.state === "ENDED")
      return step({ publication: { status: "ENDED" } }, { status: "ENDED" });
    if (type !== "QUANTITY") refuse("UNSUPPORTED");
    const { quantity, ifVersion } = action;
    if (!Number.isSafeInteger(quantity) || quantity < 0)
      refuse("INVALID_FIELD", { field: "quantity" });
    if (current.version !== ifVersion) refuse("VERSION_MISMATCH");
    if (quantity > current.quantity) {
      const increase = { offerId: id, from: current.quantity, to: quantity };
      if ((await allowIncrease?.(increase)) !== true) refuse("UNSUPPORTED");
      if ((await lookup(id, known))?.version !== ifVersion)
        refuse("VERSION_MISMATCH");
    }
    return step({ stock: { available: quantity } }, { quantity });
  }

  async function confirm(at, known, deadline) {
    let entry = known;
    if (entry.state === "SENDING" && entry.type !== "CREATE") return null;
    let left = waitBudgetMs;
    const pause = async (ms) => {
      if (ms > left || now() + ms > deadline) return false;
      left -= ms;
      if (ms > 0) await wait(ms);
      return true;
    };
    for (let n = 0; entry.operation; n++) {
      if (n === ATTEMPTS || !(await pause(Math.max(0, entry.retryAt - now()))))
        return null;
      const res = await request("GET", entry.operation);
      if (res.status === 303 && res.location === OFFERS + "/" + entry.offerId)
        entry = save(at, { ...entry, operation: null });
      else if (res.status === 202)
        entry = save(at, {
          ...entry,
          retryAt: now() + (res.retryAfter ?? PAUSE_MS / 1000) * 1000,
        });
      else {
        // Leave the path for manual readback, but no longer advertise a
        // pending receipt after an invalid status or mismatched redirect.
        save(at, { ...entry, retryAt: null });
        return null;
      }
    }
    let id = entry.offerId;
    for (let n = 0; !id; n++) {
      const res = await request(
        "GET",
        "/sale/offers?external.id=" + entry.externalId + "&limit=2",
      );
      const rows = res.status === 200 ? res.data?.offers : null;
      if (!Array.isArray(rows) || rows.length > 1) return null;
      id = offerId(rows[0]?.id);
      if (rows.length && !id) return null;
      if (!id && (n + 1 === ATTEMPTS || !(await pause(PAUSE_MS)))) return null;
    }
    for (let n = 0; ; n++) {
      const seen = await peek(id, entry.externalId);
      if (seen && Object.entries(entry.expect).every(([k, v]) => seen[k] === v))
        break;
      if (n + 1 === ATTEMPTS || !(await pause(PAUSE_MS))) return null;
    }
    if (entry.type === "CREATE") {
      const clash = (offer) =>
        (offer.id === id) !== (offer.externalId === entry.externalId);
      if (imported.some(clash)) return null;
      journal.put(createdKey, {
        offers: { ...created(), [id]: entry.externalId },
      });
    }
    return save(at, {
      ...entry,
      state: "DONE",
      offerId: id,
      result: {
        externalOfferId: id,
        namespace: NAMESPACE,
        at: clock().toISOString(),
      },
    }).result;
  }

  async function apply(key, action, { deadlineMs } = {}) {
    const deadline = until(deadlineMs);
    const at = keyOf("apply", key);
    await verifySeller(at);
    const sent = digest(action);
    const known = journal.get(at);
    if (known && known.state !== "REFUSED") {
      if (known.action !== sent) refuse("IDEMPOTENCY_CONFLICT");
      const result =
        known.state === "DONE"
          ? known.result
          : await confirm(at, known, deadline);
      need(result, "The Allegro write outcome is unknown");
      return result;
    }
    const { type } = action;
    const step =
      type === "CREATE"
        ? createStep(
            action.offer ?? {},
            digest([sellerId, workspaceId, accountId, type, key]).slice(0, 32),
          )
        : await patchStep(action);
    const { method, path, body, ...intent } = step;
    if (!method)
      return save(at, {
        state: "DONE",
        type,
        action: sent,
        ...intent,
        result: {
          externalOfferId: intent.offerId,
          namespace: NAMESPACE,
          at: clock().toISOString(),
        },
      }).result;
    if (now() >= deadline) refuse("DEADLINE_EXCEEDED");
    let release;
    if (type === "CREATE") {
      // Count distinct create keys, including requests whose response was lost.
      const slots = keyOf("reservations");
      const reserved = new Set([
        ...Object.values(created()),
        ...(journal.get(slots)?.markers ?? []),
        intent.externalId,
      ]);
      if (reserved.size > MAX_CREATED) refuse("UNSUPPORTED");
      journal.put(slots, { markers: [...reserved] });
      release = () => {
        reserved.delete(intent.externalId);
        journal.put(slots, { markers: [...reserved] });
      };
    }
    let entry = save(at, { state: "SENDING", type, action: sent, ...intent });
    const res = await request(method, path, body, deadline).catch((error) => {
      if (["SELLER_UNVERIFIED", "DEADLINE_EXCEEDED"].includes(error?.code)) {
        save(at, { ...entry, state: "REFUSED" });
        release?.();
        refuse(error.code);
      }
      throw error;
    });
    if (REFUSED.has(res.status)) {
      save(at, { ...entry, state: "REFUSED", status: res.status });
      release?.();
      refuse(res.status === 429 ? "RATE_LIMITED" : "REJECTED", {
        retryAfterSeconds: res.retryAfter ?? undefined,
      });
    }
    need(
      [200, 201, 202].includes(res.status),
      "Allegro answered " + res.status + ", the write outcome is unknown",
    );
    const operation =
      res.status === 202 ? OPERATION.exec(res.location ?? "") : null;
    const found = res.status === 202 ? operation?.[1] : offerId(res.data?.id);
    need(
      found && (!entry.offerId || found === entry.offerId),
      "Allegro did not acknowledge this offer, the write outcome is unknown",
    );
    entry = save(at, {
      ...entry,
      state: "SENT",
      offerId: found,
      operation: operation?.[0] ?? null,
      retryAt: operation
        ? now() + (res.retryAfter ?? PAUSE_MS / 1000) * 1000
        : null,
    });
    const result = await confirm(at, entry, deadline);
    need(result, "The Allegro write outcome is unknown");
    return result;
  }

  async function result(key, { deadlineMs } = {}) {
    const deadline = until(deadlineMs);
    await verifySeller();
    const at = keyOf("apply", key);
    const entry = journal.get(at);
    if (!entry || entry.state === "REFUSED") return null;
    return entry.state === "DONE" ? entry.result : confirm(at, entry, deadline);
  }
  const queued =
    (task) =>
    (...args) =>
      inTurn(journal, () => task(...args));

  return {
    identity: () => ({
      marketplace: "allegro",
      account: sellerId,
      namespace: NAMESPACE,
    }),
    categories: async () => structuredClone(categories),
    schema: async (categoryId) =>
      Object.hasOwn(schemas, categoryId)
        ? structuredClone(schemas[categoryId])
        : null,
    offer: queued(async (id) => {
      await verifySeller();
      return lookup(id);
    }),
    offers: queued(offers),
    sale: queued(
      async (saleId) =>
        (await sold()).find((sale) => sale.id === saleId) ?? null,
    ),
    sales: queued(sold),
    documentForSale: queued(documentForSale),
    apply: queued(apply),
    result: queued(result),
    pendingUntil: queued(async (key) => {
      const entry = journal.get(keyOf("apply", key));
      if (entry?.state !== "SENT" || !entry.offerId) return null;
      const receipt = OPERATION.exec(entry.operation ?? "");
      return receipt?.[1] === entry.offerId ? entry.retryAt : null;
    }),
  };
}
