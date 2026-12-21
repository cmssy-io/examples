import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogFetch } from "./catalog-test-fetch";

const delivery = vi.fn();

vi.mock("next/headers", () => ({
  draftMode: async () => ({ isEnabled: false }),
}));
vi.mock("@/cmssy.config", () => ({
  cmssy: {
    org: "acme",
    workspaceSlug: "shop",
    fetch: catalogFetch(delivery),
    draftSecret: "x".repeat(16),
  },
}));
vi.mock("@/services/site", () => ({
  fetchShopSettings: async () => ({ tax: null, lowStockThreshold: null }),
  fetchProductRoles: async () => null,
}));

const { loadCategories, loadProductBySlug, loadProductPaths } =
  await import("./catalog");

type Row = { id: string; data: Record<string, unknown> };
type Vars = {
  modelSlug: string;
  filter?: { slug?: string; category?: string };
  stockState?: string | null;
};

const FLAT: Row[] = [
  { id: "c-bearings", data: { name: "Bearings", slug: "bearings" } },
  { id: "c-seals", data: { name: "Seals", slug: "seals" } },
];
const TREE: Row[] = [
  { id: "c-parts", data: { name: "Parts", slug: "parts" } },
  {
    id: "c-bearings",
    data: { name: "Bearings", slug: "bearings", parent: "c-parts" },
  },
  { id: "c-seals", data: { name: "Seals", slug: "seals", parent: "c-parts" } },
  { id: "c-tools", data: { name: "Tools", slug: "tools" } },
];

const BRANDS: Row[] = [{ id: "b-skf", data: { name: "SKF", slug: "skf" } }];

const PRODUCTS = [
  {
    id: "p1",
    data: {
      title: "Ball bearing",
      slug: "ball",
      category: "c-bearings",
      brand: "b-skf",
    },
  },
  {
    id: "p2",
    data: { title: "Oil seal", slug: "oil-seal", category: "c-seals" },
  },
  {
    id: "p3",
    data: {
      title: "Wrench",
      slug: "wrench",
      category: "c-tools",
      brand: "b-skf",
    },
  },
  { id: "p4", data: { title: "Loose part", slug: "loose" } },
].map((row) => ({
  ...row,
  data: { price: 10, ...row.data } as Record<string, unknown>,
  variantCount: 0,
  variantPriceRange: null,
  available: 5,
  variants: [],
}));

let categories: Row[] = FLAT;

function page<T>(items: T[]) {
  return {
    public: {
      model: { records: { items, total: items.length, hasMore: false } },
    },
  };
}

beforeEach(() => {
  categories = FLAT;
  delivery.mockReset();
  delivery.mockImplementation(async (_doc, vars: Vars) => {
    if (vars.modelSlug === "category") return page(categories);
    if (vars.modelSlug === "brand") return page(BRANDS);
    const { slug, category } = vars.filter ?? {};
    return page(
      PRODUCTS.filter(
        (row) =>
          (!slug || row.data.slug === slug) &&
          (!category || row.data.category === category) &&
          (!vars.stockState || vars.stockState === "in"),
      ),
    );
  });
});

describe("a category's parent", () => {
  it("is the related record's id, and null on a category without one", async () => {
    categories = TREE;

    const loaded = await loadCategories("en");

    expect(delivery.mock.calls[0]?.[1]).toMatchObject({
      modelSlug: "category",
      translations: "LOCALIZED",
      locale: "en",
      sort: "sortOrder_asc",
    });
    expect(loaded.map((category) => [category.id, category.parentId])).toEqual([
      ["c-parts", null],
      ["c-bearings", "c-parts"],
      ["c-seals", "c-parts"],
      ["c-tools", null],
    ]);
  });
});

describe("a category list longer than one page", () => {
  it("is read to the end, so a late category keeps its place in the tree", async () => {
    const many: Row[] = Array.from({ length: 60 }, (_, index) => ({
      id: `c-${index}`,
      data: {
        name: `Category ${index}`,
        slug: `category-${index}`,
        ...(index === 59 ? { parent: "c-0" } : {}),
      },
    }));
    delivery.mockImplementation(async (_doc, vars: Vars) => {
      const { offset = 0, limit = 50 } = vars as {
        offset?: number;
        limit?: number;
      };
      const items = many.slice(offset, offset + limit);
      return {
        public: {
          model: {
            records: {
              items,
              total: many.length,
              hasMore: offset + items.length < many.length,
            },
          },
        },
      };
    });

    const loaded = await loadCategories("en");

    expect(loaded).toHaveLength(60);
    expect(loaded.find((category) => category.id === "c-59")?.parentId).toBe(
      "c-0",
    );
  });
});

describe("a product's address before any category has a parent", () => {
  it("is /catalog/<category slug>/<slug>, on the page and in a listing", async () => {
    expect((await loadProductBySlug("ball", "en"))?.path).toBe(
      "/catalog/bearings/ball",
    );
    expect(await loadProductPaths("flat")).toEqual([
      "/catalog/bearings/ball",
      "/catalog/seals/oil-seal",
      "/catalog/wrench",
      "/catalog/loose",
    ]);
  });
});

describe("a product's address in a category tree", () => {
  beforeEach(() => {
    categories = TREE;
  });

  it("carries every category from the root down, on the page and in a listing", async () => {
    expect((await loadProductBySlug("ball", "en"))?.path).toBe(
      "/catalog/parts/bearings/ball",
    );
    expect(await loadProductPaths("tree")).toEqual([
      "/catalog/parts/bearings/ball",
      "/catalog/parts/seals/oil-seal",
      "/catalog/tools/wrench",
      "/catalog/loose",
    ]);
  });
});

it("walks sitemap pages by cursor and keeps the last product address", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug === "category") return page(FLAT);
    if (vars.after === "cursor")
      return {
        public: {
          model: {
            records: { items: [PRODUCTS[1]], total: 2, hasMore: false },
          },
        },
      };
    return {
      public: {
        model: {
          records: {
            items: [PRODUCTS[0]],
            total: 2,
            hasMore: true,
            nextCursor: "cursor",
          },
        },
      },
    };
  });
  expect(await loadProductPaths("en")).toEqual([
    "/catalog/bearings/ball",
    "/catalog/seals/oil-seal",
  ]);
});

it("refuses a partial sitemap when a new product appears before the cursor", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug === "category") return page(FLAT);
    const records =
      vars.after === "cursor"
        ? { items: [PRODUCTS[1]], total: 3, hasMore: false }
        : {
            items: [PRODUCTS[0]],
            total: 2,
            hasMore: true,
            nextCursor: "cursor",
          };
    return { public: { model: { records } } };
  });
  await expect(loadProductPaths("en")).rejects.toThrow(
    /changed during sitemap/,
  );
});
