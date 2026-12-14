import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CMSSY_RECORD_DRAFT_HEADER,
  encodeCmssyRecordDraft,
  mintCmssyRecordDraftToken,
} from "@cmssy/core";

const SECRET = "s".repeat(32);
const queryScoped = vi.fn();
const draft = { isEnabled: false };
let sent = new Headers();

vi.mock("next/headers", () => ({
  draftMode: async () => draft,
  headers: async () => sent,
}));
vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop", draftSecret: SECRET },
}));
vi.mock("@cmssy/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cmssy/core")>()),
  createCmssyClient: () => ({ queryScoped }),
}));
vi.mock("@/services/site", () => ({
  fetchShopSettings: async () => ({
    tax: { rates: new Map([["reduced", 8]]) },
    lowStockThreshold: null,
  }),
  fetchProductRoles: async () => null,
}));

const { loadProductBySlug, loadProductWithDraft } =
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
  if (modelSlug === "product") return [STORED];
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
  sent = new Headers();
  queryScoped.mockReset();
  queryScoped.mockImplementation(async (_doc, vars: { modelSlug: string }) => ({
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
  it("previews signed product values without changing stored availability", async () => {
    await send({ inventory: "26", unit: "pcs", taxRate: "8", price: "12.50" });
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

  it("resolves a signed tax choice using the shop rates", async () => {
    await send({ taxRate: "reduced" });
    expect((await loadProductBySlug("valve-52", "en"))?.taxRate).toBe(8);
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
