import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogFetch } from "./catalog-test-fetch";

const SECRET = "s".repeat(32);
const delivery = vi.fn();
const draft = { isEnabled: false };

vi.mock("next/headers", () => ({ draftMode: async () => draft }));
vi.mock("@/cmssy.config", () => ({
  cmssy: {
    org: "acme",
    workspaceSlug: "shop",
    fetch: catalogFetch(delivery),
    draftSecret: SECRET,
  },
}));
vi.mock("@/lib/cmssy/member-token", () => ({
  memberAccessToken: vi.fn(async (): Promise<string | undefined> => undefined),
}));
vi.mock("@/services/channel", () => ({
  activeChannel: async () => ({ channel: { key: "trade" }, probe: null }),
}));
vi.mock("@/services/site", () => ({
  resolveSiteLocales: async () => ({ locales: ["en"] }),
  fetchShopSettings: async () => ({ tax: null, lowStockThreshold: null }),
  fetchProductRoles: async () => null,
}));

const { loadMegaMenu, loadNavigationCategories } =
  await import("../blocks/site-header/load-mega");
const { loadProductBySlug, loadProducts } = await import("./catalog");

type Vars = {
  modelSlug: string;
  filter?: { slug?: string; category?: string };
  previewSecret?: string | null;
};

const BRAND = { id: "b-draft", data: { name: "Draftco", slug: "draftco" } };
const PUBLISHED = { id: "p-live", data: { title: "Live", slug: "live" } };
const DRAFT = {
  id: "p-draft",
  data: { title: "Valve 52", slug: "valve-52-g14", brand: "b-draft" },
};

function product(row: { id: string; data: Record<string, unknown> }) {
  return {
    ...row,
    data: { price: 10, ...row.data },
    variantCount: 0,
    variantPriceRange: null,
    available: 5,
    variants: [],
  };
}

function page<T>(items: T[]) {
  return {
    public: {
      model: { records: { items, total: items.length, hasMore: false } },
    },
  };
}

function calls(modelSlug: string): Vars[] {
  return delivery.mock.calls
    .map(([, vars]) => vars as Vars)
    .filter((vars) => vars.modelSlug === modelSlug);
}

beforeEach(() => {
  draft.isEnabled = false;
  delivery.mockReset();
  delivery.mockImplementation(async (_doc, vars: Vars) => {
    const preview = vars.previewSecret === SECRET;
    if (vars.modelSlug === "brand") return page(preview ? [BRAND] : []);
    const slug = vars.filter?.slug;
    const rows = preview ? [PUBLISHED, DRAFT] : [PUBLISHED];
    if (_doc.includes("ProductCatalog")) {
      return {
        public: {
          pricing: {
            catalog: {
              items: rows.map((row) => ({ record: product(row), price: null })),
              total: rows.length,
              hasMore: false,
              facets: { stock: {}, values: {}, bins: [], ceiling: 0 },
            },
          },
        },
      };
    }
    return page(
      rows.filter((row) => !slug || row.data.slug === slug).map(product),
    );
  });
});

it("includes parent categories for header selection only", async () => {
  const locale = "en-GB";
  delivery.mockImplementation(async (_doc, vars: Vars) => {
    if (vars.modelSlug === "category")
      return page([
        { id: "p", data: { name: "Fluid", slug: "fluid" } },
        { id: "c", data: { name: "Valves", slug: "valves", parent: "p" } },
      ]);
    if (vars.modelSlug !== "product") return page([]);
    return page([
      product({ ...PUBLISHED, data: { ...PUBLISHED.data, category: "c" } }),
    ]);
  });
  expect(await loadNavigationCategories(locale)).toMatchObject([
    { id: "p", isLeaf: false },
    { id: "c", isLeaf: true },
  ]);
  expect(await loadMegaMenu(locale)).toMatchObject([{ id: "c" }]);
});

it("renders menu metadata without reading any products", async () => {
  delivery.mockImplementation(async () =>
    page([{ id: "c", data: { name: "Bearings", slug: "bearings" } }]),
  );
  expect(await loadMegaMenu("fr")).toMatchObject([{ slug: "bearings" }]);
  expect(calls("product")).toHaveLength(0);
});

describe("a draft product in Next draft mode", () => {
  it("reads the product and its brand with the draft secret", async () => {
    draft.isEnabled = true;

    const found = await loadProductBySlug("valve-52-g14", "en");

    expect(found?.id).toBe("p-draft");
    expect(found?.brand).toEqual({
      id: "b-draft",
      name: "Draftco",
      slug: "draftco",
    });
    expect(calls("product").map((vars) => vars.previewSecret)).toEqual([
      SECRET,
    ]);
    expect(calls("brand")).toMatchObject([
      {
        previewSecret: SECRET,
        translations: "LOCALIZED",
        locale: "en",
        sort: "name_asc",
      },
    ]);
  });

  it("never sends the secret outside draft mode", async () => {
    await loadProductBySlug("valve-52-g14", "de");

    expect(delivery).toHaveBeenCalled();
    for (const [, vars] of delivery.mock.calls) {
      expect((vars as Vars).previewSecret ?? null).toBeNull();
    }
  });

  it("lists drafts past the shared cache and leaves nothing in it for visitors", async () => {
    draft.isEnabled = true;
    const first = await loadProducts({ locale: "pl" });
    await loadProducts({ locale: "pl" });

    expect(first.items.map((item) => item.id)).toEqual(["p-live", "p-draft"]);
    expect(calls("product").map((vars) => vars.previewSecret)).toEqual([
      SECRET,
      SECRET,
    ]);

    draft.isEnabled = false;
    const visitor = await loadProducts({ locale: "pl" });
    await loadProducts({ locale: "pl" });

    expect(visitor.items.map((item) => item.id)).toEqual(["p-live"]);
    expect(calls("product").map((vars) => vars.previewSecret ?? null)).toEqual([
      SECRET,
      SECRET,
      null,
      null,
    ]);
  });
});

it("previews only the open branch and hides restricted prices in the grid", async () => {
  const { menuPreviewAction, productGridAction } =
    await import("./actions/prices");
  draft.isEnabled = true;
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug === "brand") return page([BRAND]);
    if (vars.modelSlug === "category")
      return page([
        { id: "c", data: { slug: "parent", name: "Parent" } },
        { id: "d", data: { slug: "child", name: "Child", parent: "c" } },
      ]);
    return {
      public: {
        pricing: {
          catalog: {
            items: [{ record: product(DRAFT), price: null }],
            total: 5001,
            hasMore: true,
            priceWithheld: "MEMBERS_ONLY",
            facets: { stock: {}, values: {}, bins: [], ceiling: 0 },
          },
        },
      },
    };
  });
  const preview = await menuPreviewAction("c", "en");
  expect(preview).toMatchObject({
    count: 5001,
    lines: [{ title: "Valve 52" }],
    brands: [{ name: "Draftco" }],
  });
  expect(preview?.lines[0]).not.toHaveProperty("price");
  const grid = await productGridAction("d", "-price", 500, "en");
  expect(grid.items[0]).toMatchObject({
    fromPrice: 0,
    tiers: [],
    pricing: { kind: "withheld" },
  });
  expect(calls("product")).toMatchObject([
    {
      limit: 8,
      offset: 0,
      scopeValues: ["c", "d"],
      channel: "trade",
      previewSecret: SECRET,
    },
    {
      limit: 50,
      offset: 0,
      filter: { category: "d" },
      sort: "-price",
      channel: "trade",
      previewSecret: SECRET,
    },
  ]);
});

it("only recovers an explicit member refusal through the same withheld channel", async () => {
  const { CmssyGraphqlError } = await import("@cmssy/core");
  const { memberAccessToken } = await import("./cmssy/member-token");
  const { loadPricedProducts } = await import("@/services/prices");
  vi.mocked(memberAccessToken).mockResolvedValueOnce("buyer");
  delivery.mockImplementation(async (doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    if (doc.includes("MemberCatalog"))
      throw new CmssyGraphqlError("refused", [
        {
          message: "refused",
          extensions: { reason: "COMPANY_MEMBERS_ONLY", channel: "trade" },
        },
      ]);
    return {
      public: {
        pricing: {
          catalog: {
            items: [{ record: product(PUBLISHED), price: null }],
            total: 1,
            hasMore: false,
            priceWithheld: "COMPANY_MEMBERS_ONLY",
            facets: { stock: {}, values: {}, bins: [], ceiling: 0 },
          },
        },
      },
    };
  });
  const data = await loadPricedProducts({ locale: "en", categoryId: "c" });
  expect(calls("product")).toMatchObject([
    { channel: "trade", filter: { category: "c" } },
    { channel: "trade", filter: { category: "c" } },
  ]);
  expect(data.priceVisible).toBe(false);
  expect(data.items[0].pricing).toEqual({
    kind: "withheld",
    reason: "COMPANY_MEMBERS_ONLY",
  });
});
