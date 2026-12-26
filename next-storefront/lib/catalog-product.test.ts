import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
} from "@cmssy/core";
import { catalogFetch } from "./catalog-test-fetch";

const SECRET = "s".repeat(32);
const delivery = vi.fn();
const draft = { isEnabled: false };
let taxKey = "taxRate";
let currency = "EUR";
let stockItem: Record<string, unknown>;
let sent = new Headers();

vi.mock("next/headers", () => ({
  draftMode: async () => draft,
  headers: async () => sent,
}));
vi.mock("@/cmssy.config", () => ({
  cmssy: {
    org: "acme",
    workspaceSlug: "shop",
    fetch: catalogFetch(delivery),
    draftSecret: SECRET,
  },
}));
vi.mock("@/services/site", () => ({
  fetchShopSettings: async () => ({
    tax: {
      rates: new Map([
        ["reduced", 8],
        ["2", 8],
        ["vat8", 8],
      ]),
    },
    lowStockThreshold: null,
    currency,
  }),
  fetchProductRoles: async () => ({ taxRate: taxKey }),
}));

const { loadProductBySlug, loadProductWithDraft, visibleDraft } =
  await import("./catalog-product");

const STORED = {
  id: "p-1",
  data: {
    title: "Valve 52",
    slug: "valve-52",
    sku: "V-52",
    price: 10,
    inventory: 5,
    taxRate: 23,
    packaging: null,
    category: "c-valves",
  },
  variantCount: 0,
  variantPriceRange: null,
  available: 5,
  variants: [],
};

const CATEGORIES = [
  { id: "c-parts", data: { name: "Parts", slug: "parts" } },
  {
    id: "c-valves",
    data: { name: "Valves", slug: "valves", parent: "c-parts" },
  },
  { id: "c-seals", data: { name: "Seals", slug: "seals" } },
];

function rowsOf(modelSlug: string) {
  if (modelSlug === "product") return [stockItem];
  return modelSlug === "category" ? CATEGORIES : [];
}

async function send(
  values: Record<string, string>,
  { recordId = "p-1", locale = "en", secret = SECRET } = {},
) {
  const payload = encodeCmssyRecordDraft({ recordId, locale, values });
  const token = await mintCmssyRecordDraftToken(secret, payload);
  sent = new Headers({ [CMSSY_RECORD_DRAFT_HEADER]: `${token} ${payload}` });
}

beforeEach(() => {
  draft.isEnabled = true;
  stockItem = STORED;
  taxKey = "taxRate";
  sent = new Headers();
  delivery.mockReset();
  delivery.mockImplementation(async (_doc, vars: { modelSlug: string }) => ({
    public: {
      model: {
        records: {
          items: rowsOf(vars.modelSlug),
          total: 1,
          hasMore: false,
        },
      },
    },
  }));
});

describe("the product page and the editor's unsaved values", () => {
  it("reads a yen price as whole yen", async () => {
    stockItem = { ...STORED, data: { ...STORED.data, price: 1000 } };
    currency = "JPY";
    const product = await loadProductBySlug("valve-52", "en");
    currency = "EUR";
    expect(product?.price).toBe(1000);
  });

  it("previews canonical prices and leaves the public price unchanged", async () => {
    stockItem = { ...STORED, data: { ...STORED.data, price: 669 } };
    await send({ price: "299.99" });
    const preview = await loadProductWithDraft("valve-52", "en");
    expect(preview?.product.price).toBe(29999);
    expect(preview?.product.fromPrice).toBe(29999);
    expect(visibleDraft(preview!.product, preview!.applied)?.fields).toEqual(["price"]);
    draft.isEnabled = false;
    expect((await loadProductBySlug("valve-52", "en"))?.price).toBe(66900);
    draft.isEnabled = true;
    await send({ price: "-1" });
    const invalid = await loadProductWithDraft("valve-52", "en");
    expect(invalid?.product.price).toBe(66900);
    expect(invalid?.applied?.fields).toEqual([]);
    await send({ price: "12.50", title: "Test" });
    const mixed = await loadProductWithDraft("valve-52", "en");
    expect(mixed?.product).toMatchObject({ title: "Test", fromPrice: 66900 });
    expect(mixed?.applied?.fields).toEqual(["title"]);
  });

  it("previews signed product values without changing stored availability", async () => {
    await send({ inventory: "26", unit: "pcs", taxRate: "8", price: "12.5" });
    const loaded = await loadProductWithDraft("valve-52", "en");
    expect(loaded?.product).toMatchObject({
      available: 26,
      unit: "pcs",
      taxRate: 8,
      price: 1250,
    });
    expect(loaded?.applied?.fields).toContain("inventory");
    expect(STORED.available).toBe(5);
    await send({ inventory: "0" });
    expect((await loadProductBySlug("valve-52", "en"))?.available).toBe(0);
    draft.isEnabled = false;
    expect((await loadProductBySlug("valve-52", "en"))?.available).toBe(5);
  });

  it("distinguishes cleared inventory from zero and supports fractional stock", async () => {
    await send({ inventory: "" });
    expect((await loadProductBySlug("valve-52", "en"))?.available).toBeNull();
    await send({ inventory: "0.5" });
    expect((await loadProductBySlug("valve-52", "en"))?.available).toBe(0.5);
  });

  it("uses the demo tax role even when a legacy numeric rate is present", async () => {
    taxKey = "taxRateId";
    await send({ taxRateId: "vat8" });
    expect((await loadProductBySlug("valve-52", "en"))?.taxRate).toBe(8);
  });

  it("resolves numeric-looking rate IDs when the original rate is unset", async () => {
    stockItem = { ...STORED, data: { ...STORED.data, taxRate: null } };
    await send({ taxRate: "2" });
    expect((await loadProductBySlug("valve-52", "en"))?.taxRate).toBe(8);
  });

  it("applies inventory when tracking was previously disabled", async () => {
    stockItem = {
      ...STORED,
      available: null,
      data: { ...STORED.data, inventory: null },
    };
    await send({ inventory: "27" });
    expect((await loadProductBySlug("valve-52", "en"))?.available).toBe(27);
  });

  it("reports only displayed edits when variants set price and stock", async () => {
    stockItem = {
      ...STORED,
      variantCount: 1,
      variantPriceRange: { min: 1100 },
      variants: [
        { id: "v", price: 1100, inventory: 5, selectedOptions: [], tiers: [] },
      ],
    };
    await send({ title: "New", inventory: "27", price: "15" });
    const loaded = await loadProductWithDraft("valve-52", "en");
    expect(loaded?.product).toMatchObject({
      title: "New",
      available: 5,
      fromPrice: 1100,
    });
    expect(visibleDraft(loaded!.product, loaded!.applied)?.fields).toEqual([
      "title",
    ]);
  });

  it("does not confirm a price overridden by the buyer price list", async () => {
    taxKey = "taxRateId";
    await send({ inventory: "27", price: "15", taxRateId: "vat8" });
    const loaded = await loadProductWithDraft("valve-52", "en");
    const priced = {
      ...loaded!.product,
      pricing: {
        kind: "priced" as const,
        badge: "member" as const,
        currency: "PLN",
        displayMode: "net" as const,
        taxTreatmentKind: "standard" as const,
      },
    };
    expect(visibleDraft(priced, loaded!.applied)?.fields).toEqual([
      "inventory",
      "taxRateId",
    ]);
    const gross = {
      ...priced,
      pricing: { ...priced.pricing, displayMode: "gross" as const },
    };
    expect(visibleDraft(gross, loaded!.applied)?.fields).toEqual(["inventory"]);
    const withheld = {
      ...priced,
      pricing: { kind: "withheld" as const, reason: "MEMBERS_ONLY" as const },
    };
    expect(visibleDraft(withheld, loaded!.applied)?.fields).toEqual([
      "inventory",
    ]);
  });

  it("shows the unsaved text over the stored product", async () => {
    await send({ title: "Valve 52 unsaved", packaging: "Box of 4" });

    const product = await loadProductBySlug("valve-52", "en");

    expect(product?.title).toBe("Valve 52 unsaved");
    expect(product?.packaging).toBe("Box of 4");
    expect(product?.price).toBe(1000);
    expect(product?.sku).toBe("V-52");
  });

  it("keeps the saved record's address while a slug or a category is unsaved", async () => {
    await send({
      title: "Valve 52 unsaved",
      slug: "valve-53",
      category: "c-seals",
    });

    const product = await loadProductBySlug("valve-52", "en");

    expect(product?.title).toBe("Valve 52 unsaved");
    expect(product?.path).toBe("/catalog/parts/valves/valve-52");
  });

  it("shows the stored product to a visitor who sends the same header", async () => {
    await send({ title: "Valve 52 unsaved" });
    draft.isEnabled = false;

    const product = await loadProductBySlug("valve-52", "en");

    expect(product?.title).toBe("Valve 52");
  });

  it("ignores values typed in another language, for another record or signed with another secret", async () => {
    await send({ title: "Zawor 52" }, { locale: "pl" });
    expect((await loadProductBySlug("valve-52", "en"))?.title).toBe("Valve 52");

    await send({ title: "Other" }, { recordId: "p-2" });
    expect((await loadProductBySlug("valve-52", "en"))?.title).toBe("Valve 52");

    await send({ title: "Forged" }, { secret: "x".repeat(32) });
    expect((await loadProductBySlug("valve-52", "en"))?.title).toBe("Valve 52");
  });

  it("hands the page what the render applied, for the editor's report", async () => {
    await send({ title: "Valve 52 unsaved", packaging: "Box of 4" });

    const loaded = await loadProductWithDraft("valve-52", "en");

    expect(loaded?.applied?.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(loaded?.applied?.fields.sort()).toEqual(["packaging", "title"]);
    expect(loaded?.applied?.reason).toBeUndefined();
  });

  it("says why a draft was refused, and that a request missed the proxy", async () => {
    await send({ title: "Zawor 52" }, { locale: "pl" });
    expect((await loadProductWithDraft("valve-52", "en"))?.applied).toEqual({
      digest: null,
      fields: [],
      reason: "other-locale",
    });

    sent = new Headers();
    expect(
      (await loadProductWithDraft("valve-52", "en"))?.applied?.reason,
    ).toBe("no-proxy");
  });
});
