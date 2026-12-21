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
vi.mock("@/services/site", () => ({
  fetchShopSettings: async () => ({ tax: null, lowStockThreshold: null }),
  fetchProductRoles: async () => null,
}));

const { loadMegaMenu, loadNavigationCategories } = await import("../blocks/site-header/load-mega");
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
    { id: "p", isLeaf: false, count: 1 },
    { id: "c", isLeaf: true, count: 1 },
  ]);
  expect(await loadMegaMenu(locale)).toMatchObject([{ id: "c" }]);
});

it("keeps scoped results available if the menu scan fails and retries on the next request", async () => {
  const locale = "fr-CA";
  let fail = true;
  delivery.mockImplementation(async (_doc, vars: Vars) => {
    if (vars.modelSlug === "category")
      return page([{ id: "c1", data: { name: "Valves", slug: "valves" } }]);
    if (vars.modelSlug !== "product") return page([]);
    if (fail && !vars.filter?.category)
      throw new Error("menu scan unavailable");
    return page([
      product({ ...PUBLISHED, data: { ...PUBLISHED.data, category: "c1" } }),
    ]);
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await loadMegaMenu(locale)).toEqual([]);
    const result = await loadProducts({ locale, categoryId: "c1" });
    expect(result.items.map((item) => item.id)).toEqual(["p-live"]);
    fail = false;
    expect(await loadMegaMenu(locale)).toMatchObject([
      { slug: "valves", count: 1 },
    ]);
  } finally {
    log.mockRestore();
  }
});

describe("a draft product in Next draft mode", () => {
  it("keeps a category with only a draft product in preview and out of the public menu", async () => {
    delivery.mockImplementation(async (_doc, vars: Vars) => {
      if (vars.modelSlug === "category")
        return page([{ id: "c1", data: { name: "Valves", slug: "valves" } }]);
      if (vars.modelSlug === "product" && vars.previewSecret === SECRET) {
        return page([
          product({ ...DRAFT, data: { ...DRAFT.data, category: "c1" } }),
        ]);
      }
      return page([]);
    });
    const locale = "no";
    expect(await loadMegaMenu(locale)).toEqual([]);
    draft.isEnabled = true;
    expect(await loadMegaMenu(locale)).toMatchObject([
      { slug: "valves", count: 1 },
    ]);
    draft.isEnabled = false;
    expect(await loadMegaMenu(locale)).toEqual([]);
  });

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
    ]);
  });
});
