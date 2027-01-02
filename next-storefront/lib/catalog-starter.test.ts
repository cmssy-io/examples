import { afterAll, beforeEach, expect, it, vi } from "vitest";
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
  fetchShopSettings: async () => ({
    currency: "PLN",
    tax: null,
    lowStockThreshold: null,
  }),
  fetchProductRoles: async () => null,
}));

vi.stubEnv("NEXT_PUBLIC_CMSSY_STARTER_MODEL", "products-2");
vi.stubEnv("NEXT_PUBLIC_CMSSY_COMPATIBILITY_MODEL", "");
afterAll(() => vi.unstubAllEnvs());
const {
  loadProducts,
  loadProductBySlug,
  loadProductPaths,
  localizedProductNames,
} = await import("./catalog");

it("ignores demo brand filters in starter URLs without dropping stock filters", async () => {
  const { listingFilters } = await import("./listing");
  const params = new URLSearchParams("brand=acme&stock=low");
  expect(listingFilters(params, 100)).toMatchObject({
    brands: [],
    stocks: ["low"],
  });
});

const id = "a".repeat(24);
const data = { name: "Etui QA", sku: "ETUI-2", price: 10, inventory: 8 };
const record = {
  id,
  data,
  available: 1,
  variantCount: 0,
  variants: [],
  variantPriceRange: null,
};

beforeEach(() => {
  delivery.mockReset();
  delivery.mockImplementation((query, vars) => {
    if (query.includes("recordsByIds")) {
      return { public: { model: { recordsByIds: [{ id, data }] } } };
    }
    expect(vars.modelSlug).toBe("products-2");
    if (query.includes("ProductCatalog")) {
      expect(vars).not.toHaveProperty("facet");
      expect(vars).not.toHaveProperty("scope");
      expect(vars.filter).toEqual({});
      return {
        public: {
          pricing: {
            catalog: {
              items: [{ record, price: null }],
              total: 1,
              hasMore: false,
              facets: { stock: {}, values: {}, bins: [], ceiling: 10 },
            },
          },
        },
      };
    }
    return {
      public: {
        model: { records: { items: [record], total: 1, hasMore: false } },
      },
    };
  });
});

it("uses the starter model across listing, sitemap, product and cart without demo dictionaries", async () => {
  const listing = await loadProducts({
    locale: "pl",
    params: new URLSearchParams("compatible=" + id),
    categoryId: "demo",
    categoryIds: ["demo", "child"],
    brandId: "acme",
  });
  expect(listing.brandsAvailable).toBe(true);
  expect(listing.names.size).toBe(0);
  expect(listing.items).toMatchObject([
    { id, title: "Etui QA", available: 1, price: 1000, path: "/catalog/" + id },
  ]);
  expect(await loadProductPaths("pl")).toEqual(["/catalog/" + id]);
  expect(await loadProductBySlug(id, "pl")).toMatchObject({
    id,
    title: "Etui QA",
    available: 1,
    sku: "ETUI-2",
    path: "/catalog/" + id,
  });
  expect(await localizedProductNames("pl", [id])).toEqual({ [id]: "Etui QA" });
});

it("cannot resolve a different record with the same SKU or use an arbitrary slug", async () => {
  const foreign = "f".repeat(24);
  delivery.mockImplementationOnce(() => ({
    public: { model: { recordsByIds: [{ id: foreign, data }] } },
  }));
  expect(await loadProductBySlug(foreign, "pl")).toBeNull();
  expect(delivery.mock.calls[1][1]).toMatchObject({
    modelSlug: "products-2",
    sku: "ETUI-2",
  });
  expect(delivery.mock.calls[1][1]).not.toHaveProperty("filter");
  expect(await loadProductBySlug("ETUI-2", "pl")).toBeNull();
  expect(delivery).toHaveBeenCalledTimes(2);
});

it("counts products with no public SKU but omits their unreachable links", async () => {
  const blank = { ...record, id: "c".repeat(24), data: { ...data, sku: "  " } };
  delivery.mockImplementationOnce(() => ({
    public: {
      model: { records: { items: [blank, record], total: 2, hasMore: false } },
    },
  }));
  expect(await loadProductPaths("pl")).toEqual(["/catalog/" + id]);
  delivery.mockImplementationOnce(() => ({
    public: { model: { recordsByIds: [blank] } },
  }));
  expect(await loadProductBySlug(blank.id, "pl")).toBeNull();
  expect(delivery).toHaveBeenCalledTimes(2);
});
