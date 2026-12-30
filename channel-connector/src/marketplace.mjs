import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

// Evidence must be a complete UTC instant with the original precision.
// The calendar round trip rejects dates JS silently rolls into another month.
export function creationTime(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!match) return null;
  const fraction = match[2] ?? "";
  const start = Date.parse(value);
  if (!Number.isFinite(start) || new Date(start).toISOString() !==
      match[1] + "." + fraction.padEnd(3, "0") + "Z") return null;
  return { start, end: start + 10 ** (3 - fraction.length), exact: fraction.length === 3 };
}

export class MarketplaceError extends Error {
  name = "MarketplaceError";
  constructor(code, { field, retryAfterSeconds } = {}) {
    super("The marketplace refused: " + code);
    this.code = code;
    this.field = field;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const IDENTITY = {
  marketplace: "demo-market",
  account: "seller-1",
  namespace: "demo-offers",
};
const TAX_RATE = 23;
const CATEGORIES = [
  { id: "home", name: "Home", parentId: null, schemaVersion: null },
  { id: "mugs", name: "Mugs", parentId: "home", schemaVersion: "2026-01" },
];
const SCHEMAS = {
  mugs: {
    version: "2026-01",
    schema: {
      fields: [
        {
          id: "material",
          label: "Material",
          type: "ENUM",
          required: true,
          options: [
            { id: "ceramic", label: "Ceramic" },
            { id: "glass", label: "Glass" },
          ],
        },
        {
          id: "capacity",
          label: "Capacity",
          type: "INTEGER",
          unit: "ml",
          required: false,
          min: 50,
          max: 2000,
        },
      ],
    },
  },
};

const refuse = (code, detail) => {
  throw new MarketplaceError(code, detail);
};
const isMoney = (price) =>
  Number.isSafeInteger(price?.amountMinor) &&
  price.amountMinor > 0 &&
  /^[A-Z]{3}$/.test(price.currency ?? "");
const sameMoney = (a, b) =>
  a?.amountMinor === b?.amountMinor && a?.currency === b?.currency;

function checkContent(content) {
  if (typeof content?.title !== "string" || content.title.trim() === "")
    refuse("INVALID_FIELD", { field: "title" });
  const required = SCHEMAS[content.categoryId]?.schema.fields.filter(
    (field) => field.required,
  );
  if (!required) refuse("INVALID_FIELD", { field: "categoryId" });
  for (const field of required)
    if (!content.values?.some((v) => v.fieldId === field.id && v.values?.length))
      refuse("INVALID_FIELD", { field: field.id });
}

export function openMarketplace({
  dir,
  scope,
  clock = () => new Date(),
  faults,
  readOnly = false,
}) {
  const file = join(dir, "marketplace.json");
  if (!readOnly) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  let state = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { scope, sequence: 0, offers: {}, requests: {}, sales: {} };
  if (state.scope !== scope)
    throw new Error("The marketplace state belongs to another workspace or account");

  // Keep the last committed view for result() even when the disk is full.
  let committed = JSON.stringify(state);
  function save() {
    const tmp = join(dir, randomUUID() + ".tmp");
    try {
      if (readOnly) throw new Error("The marketplace is open read-only");
      const data = JSON.stringify(state);
      fs.writeFileSync(tmp, data, { mode: 0o600, flag: "wx", flush: true });
      fs.renameSync(tmp, file);
      committed = data;
      pendingSync = true;
      syncDirectory();
    } catch (error) {
      state = JSON.parse(committed);
      if (!readOnly) fs.rmSync(tmp, { force: true });
      throw error;
    }
  }

  let pendingSync = false;
  function syncDirectory() {
    if (!pendingSync) return;
    const directory = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(directory);
      pendingSync = false;
    } finally {
      fs.closeSync(directory);
    }
  }
  const next = (prefix) => prefix + "-" + ++state.sequence;
  const now = () => clock().toISOString();
  const copy = (value) => (value == null ? null : structuredClone(value));
  function live(offerId) {
    const offer = state.offers[offerId] ?? refuse("NOT_FOUND");
    if (offer.state === "ENDED") refuse("ENDED");
    return offer;
  }
  function create(offer) {
    const id = next("offer");
    state.offers[id] = {
      id,
      state: "ACTIVE",
      quantity: 0,
      version: "v1",
      createdAt: now(),
      endedAt: null,
      ...offer,
    };
    return state.offers[id];
  }
  function setQuantity(offer, quantity) {
    offer.quantity = quantity;
    offer.version = next("v");
  }

  function mutate(action) {
    if (action.type === "CREATE") {
      checkContent(action.offer);
      if (action.offer.price !== null && !isMoney(action.offer.price))
        refuse("INVALID_FIELD", { field: "price" });
      return create(action.offer).id;
    }
    const offer = live(action.offerId);
    switch (action.type) {
      case "CONTENT":
        checkContent(action.content);
        Object.assign(offer, action.content);
        break;
      case "PRICE": {
        const { price, observed = null } = action;
        if (!isMoney(price) || (observed !== null && !isMoney(observed)))
          refuse("INVALID_FIELD", { field: "price" });
        if (sameMoney(offer.price, price)) break;
        if (observed !== null && !sameMoney(offer.price, observed)) refuse("PRICE_CONFLICT");
        offer.price = { amountMinor: price.amountMinor, currency: price.currency };
        break;
      }
      case "QUANTITY":
        if (!Number.isSafeInteger(action.quantity) || action.quantity < 0)
          refuse("INVALID_FIELD", { field: "quantity" });
        if (offer.version !== action.ifVersion) refuse("VERSION_MISMATCH");
        setQuantity(offer, action.quantity);
        break;
      case "STATE":
        if (action.state !== "ENDED") refuse("UNSUPPORTED");
        offer.state = "ENDED";
        offer.endedAt = now();
        break;
      default:
        refuse("UNSUPPORTED");
    }
    return offer.id;
  }

  const read = (name, find) => async (argument) => {
    await faults?.(`marketplace.${name}:before`, argument);
    return copy(find(argument));
  };

  return {
    identity: () => ({ ...IDENTITY }),
    categories: read("categories", () => CATEGORIES),
    schema: read("schema", (categoryId) => SCHEMAS[categoryId]),
    offer: read("offer", (offerId) => state.offers[offerId]),
    result: read("result", (key) => {
      syncDirectory();
      return state.requests[key];
    }),
    sale: read("sale", (saleId) => state.sales[saleId]),
    sales: read("sales", (offerId) =>
      Object.values(state.sales).filter((sale) => offerId === undefined || sale.offerId === offerId),
    ),
    offers: read("offers", ({ after = null, limit = 100 } = {}) => {
      const rows = Object.values(state.offers)
        .filter((offer) => offer.state !== "ENDED")
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      const start = after === null ? 0 : rows.findIndex((o) => o.id === after) + 1;
      const items = rows.slice(start, start + limit);
      return {
        items,
        next: start + limit < rows.length ? items.at(-1).id : null,
      };
    }),
    async apply(key, action) {
      await faults?.("marketplace.apply:before", action);
      if (!state.requests[key]) {
        const externalOfferId = mutate(copy(action));
        state.requests[key] = {
          externalOfferId,
          namespace: IDENTITY.namespace,
          at: now(),
        };
        save();
      }
      syncDirectory();
      await faults?.("marketplace.apply:after", action);
      return copy(state.requests[key]);
    },
    seed(offer) {
      const created = create({ price: null, sku: null, ...offer });
      save();
      return copy(created);
    },
    buy(offerId, quantity, soldAt = now()) {
      const offer = live(offerId);
      if (!isMoney(offer.price) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > offer.quantity)
        refuse("OUT_OF_STOCK");
      setQuantity(offer, offer.quantity - quantity);
      // Sibling offers share the stock pool. Invalidate their pending writes too.
      for (const other of Object.values(state.offers))
        if (other !== offer && other.sku === offer.sku && other.state !== "ENDED")
          other.version = next("v");
      const id = next("sale");
      state.sales[id] = {
        id,
        offerId,
        sku: offer.sku,
        title: offer.title,
        quantity,
        unitPrice: offer.price.amountMinor,
        currency: offer.price.currency,
        taxRate: TAX_RATE,
        soldAt,
      };
      save();
      return copy(state.sales[id]);
    },
  };
}
