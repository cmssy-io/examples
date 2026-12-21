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

const { localizedProductNames, loadProducts, productFilter, needsSubcategory } =
  await import("./catalog");

const BRANDS = [
  { id: "b-skf", data: { name: "SKF", slug: "skf" } },
  { id: "b-festo", data: { name: "Festo", slug: "festo" } },
];

const PRODUCTS = [
  { id: "p1", data: { title: "Ball bearing", sku: "B1", brand: "b-skf" } },
  { id: "p2", data: { title: "Roller bearing", sku: "B2", brand: "b-skf" } },
  { id: "p3", data: { title: "Cylinder", sku: "C1", brand: "b-festo" } },
  { id: "p4", data: { title: "Hose", sku: "H1" } },
].map((row) => ({
  ...row,
  data: { price: 10, ...row.data },
  variantCount: 0,
  variantPriceRange: null,
  available: 5,
}));

function page<T>(items: T[]) {
  return {
    public: {
      model: { records: { items, total: items.length, hasMore: false } },
    },
  };
}

function result(offset: number, total = 5001) {
  return {
    items: offset < total ? [{ record: PRODUCTS[2], price: null }] : [],
    total,
    hasMore: offset + 1 < total,
    facets: {
      values: { "b-skf": 5000, "b-festo": 1 },
      stock: { low: 2 },
      bins: [2],
      ceiling: 5000,
    },
    priceWithheld: null,
    nextChangeAt: null,
    serverTime: 123,
  };
}

beforeEach(() => {
  delivery.mockReset();
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug === "brand") return page(BRANDS);
    if (vars.modelSlug !== "product") return page([]);
    return { public: { pricing: { catalog: result(vars.offset) } } };
  });
});

describe("server catalogue", () => {
  it("uses brand IDs in the route filter", () => {
    expect(productFilter({ brandId: "b-skf" })).toEqual({ brand: "b-skf" });
  });

  it("reads just the requested page with branch, search, price and repeated filters", async () => {
    const data = await loadProducts({
      categoryIds: ["c-parent", "c-child"],
      locale: "pl",
      params: new URLSearchParams(
        "q=festo&brand=skf&brand=festo&stock=low&stock=out&min=2,25&max=20&sort=-price&page=251",
      ),
    });
    const products = delivery.mock.calls.filter(
      ([, vars]) => vars.modelSlug === "product",
    );
    expect(products).toHaveLength(1);
    expect(products[0][1]).toMatchObject({
      scopeField: "category",
      scopeValues: ["c-parent", "c-child"],
      facetField: "brand",
      facetValues: ["b-skf", "b-festo"],
      facetLabels: { "b-skf": "SKF", "b-festo": "Festo" },
      sort: "-price",
      stockStates: ["low", "out"],
      search: "festo",
      priceMin: 225,
      priceMax: 2000,
      limit: 20,
      offset: 5000,
    });
    expect(data.items[0].brand).toEqual({
      id: "b-festo",
      name: "Festo",
      slug: "festo",
    });
    expect(data.total).toBe(5001);
    expect(data.page).toBe(251);
    expect(data.brandCounts.get("skf")).toBe(5000);
    expect(data.stockCounts.get("low")).toBe(2);
    expect(data.serverTime).toBe(123);
  });

  it("corrects a stale page with one bounded retry", async () => {
    const data = await loadProducts({
      params: new URLSearchParams("page=9999"),
      brandId: "b-festo",
    });
    expect(data.page).toBe(251);
    expect(
      delivery.mock.calls
        .filter(([, v]) => v.modelSlug === "product")
        .map(([, v]) => [v.offset, v.filter.brand]),
    ).toEqual([
      [10000, "b-festo"],
      [5000, "b-festo"],
    ]);
  });
});

const priceFor = (recordId: string): import("@cmssy/core").CmssyBuyerPrice => {
  const priceAmount = { net: 90, tax: 18, gross: 108 };
  return {
    recordId,
    variantKey: null,
    tiers: [],
    currency: "EUR",
    price: 90,
    priceMax: null,
    listed: true,
    basePrice: 90,
    source: "catalogue",
    listSource: null,
    minQuantity: 1,
    maxQuantity: 999,
    increment: 1,
    displayMode: "net",
    taxRate: 20,
    taxTreatmentKind: "standard",
    priceAmount,
    priceMaxAmount: null,
    basePriceAmount: priceAmount,
  };
};

it("uses the signed-in member's channel price, clock and currency precision", async () => {
  delivery.mockImplementation(async (doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    expect(doc).toContain("MemberCatalog");
    expect(vars).toMatchObject({ channel: "jp", priceMin: 50 });
    return {
      account: {
        catalog: {
          ...result(0),
          nextChangeAt: "2026-12-22T00:00:00Z",
          items: [
            {
              record: PRODUCTS[1],
              price: {
                ...priceFor("p2"),
                displayMode: "gross",
                currency: "JPY",
                listSource: "MEMBER",
              },
            },
          ],
        },
      },
    };
  });
  const pageData = await loadProducts(
    { params: new URLSearchParams("min=50") },
    { accessToken: "buyer", channel: "jp", currency: "JPY" },
  );
  expect(pageData).toMatchObject({
    items: [
      {
        fromPrice: 108,
        pricing: { kind: "priced", currency: "JPY", badge: "member" },
      },
    ],
    factor: 1,
    nextChangeAt: "2026-12-22T00:00:00Z",
  });
});

it("does not apply a public gross overlay to a guest without a channel", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    return {
      public: {
        pricing: {
          catalog: {
            ...result(0),
            items: [
              {
                record: PRODUCTS[0],
                price: { ...priceFor("p1"), displayMode: "gross" },
              },
            ],
          },
        },
      },
    };
  });
  const { items } = await loadProducts({});
  expect(items[0].fromPrice).toBe(1000);
  expect(items[0].pricing).toBeUndefined();
});

it("withholds prices even on an empty page", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    return {
      public: {
        pricing: {
          catalog: { ...result(0, 0), priceWithheld: "MEMBERS_ONLY" },
        },
      },
    };
  });
  const data = await loadProducts({}, { channel: "member-only" });
  expect(data.priceVisible).toBe(false);
  expect(data.items).toEqual([]);
});

it("localizes just the distinct cart lines", async () => {
  delivery.mockResolvedValue({
    public: { model: { recordsByIds: [PRODUCTS[0]] } },
  });
  expect(await localizedProductNames("pl", ["p1", "p1"])).toEqual({
    p1: "Ball bearing",
  });
  expect(delivery.mock.calls.map(([, v]) => v.ids)).toEqual([["p1"]]);
});

it("resolves cart titles in distinct batches of 50", async () => {
  const ids = Array.from({ length: 51 }, (_, i) => String(i));
  delivery.mockImplementation(async (_doc, vars) => ({
    public: {
      model: {
        recordsByIds: vars.ids.map((id: string) => ({
          id,
          data: { title: "Title " + id },
        })),
      },
    },
  }));
  const names = await localizedProductNames("pl", [...ids, "0"]);
  expect(names["50"]).toBe("Title 50");
  expect(delivery.mock.calls.map(([, v]) => v.ids.length)).toEqual([50, 1]);
});

function mockLargeBrandSet() {
  const brands = Array.from({ length: 251 }, (_, i) => ({
    id: "b-" + i,
    data: { name: "Brand " + i, slug: "brand-" + i },
  }));
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug === "brand") {
      const items = brands.slice(vars.offset, vars.offset + vars.limit);
      return {
        public: {
          model: {
            records: {
              items,
              total: brands.length,
              hasMore: vars.offset + items.length < brands.length,
            },
          },
        },
      };
    }
    if (vars.modelSlug !== "product") return page([]);
    return { public: { pricing: { catalog: result(0) } } };
  });
}

it("keeps SKU search working beyond the facet size limit", async () => {
  mockLargeBrandSet();
  const data = await loadProducts({
    locale: "es",
    params: new URLSearchParams("q=C1"),
  });
  expect(data.brandsAvailable).toBe(false);
  const vars = delivery.mock.calls.find(
    ([, v]) => v.modelSlug === "product",
  )![1];
  expect(vars.search).toBe("C1");
  expect(vars.facetField).toBeUndefined();
  expect(vars.facetLabels).toBeUndefined();
});

it("keeps explicit brand selections when the picker is too large", async () => {
  mockLargeBrandSet();
  const selected = await loadProducts({
    locale: "fr",
    categoryIds: ["p", "c"],
    params: new URLSearchParams("brand=brand-250"),
  });
  const repeated = await loadProducts({
    locale: "fr",
    categoryIds: ["p", "c"],
    params: new URLSearchParams("brand=brand-250&brand=brand-12"),
  });
  expect(
    delivery.mock.calls
      .filter(([, v]) => v.modelSlug === "product")
      .map(([, v]) => v),
  ).toMatchObject([
    {
      filter: { brand: "b-250" },
      scopeField: "category",
      scopeValues: ["p", "c"],
    },
    {
      scopeField: "brand",
      scopeValues: ["b-250", "b-12"],
      facetField: "category",
      facetValues: ["p", "c"],
    },
  ]);
  expect(selected.names.get("brand-250")).toBe("Brand 250");
  expect(repeated.names.size).toBe(2);
});

it("corrects a stale currency before interpreting price bounds and page totals", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    return {
      public: {
        pricing: {
          catalog: {
            ...result(vars.offset, vars.priceMin === 50 ? 50 : 0),
            currency: "JPY",
          },
        },
      },
    };
  });
  const data = await loadProducts(
    { params: new URLSearchParams("min=50&page=2") },
    { channel: "jp", currency: "PLN" },
  );
  expect(data).toMatchObject({
    currency: "JPY",
    factor: 1,
    page: 2,
    total: 50,
  });
  expect(
    delivery.mock.calls
      .filter(([, v]) => v.modelSlug === "product")
      .map(([, v]) => [v.offset, v.priceMin]),
  ).toEqual([
    [20, 5000],
    [20, 50],
  ]);
});

it("uses the catalogue currency after a failed channel probe even without price filters", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    return {
      public: { pricing: { catalog: { ...result(0), currency: "JPY" } } },
    };
  });
  expect(await loadProducts({}, { channel: "jp" })).toMatchObject({
    currency: "JPY",
    factor: 1,
  });
  expect(
    delivery.mock.calls.filter(([, v]) => v.modelSlug === "product"),
  ).toHaveLength(1);
});

it("falls back to page one if the corrected page also disappears", async () => {
  delivery.mockImplementation(async (_doc, vars) => {
    if (vars.modelSlug !== "product") return page([]);
    return {
      public: {
        pricing: { catalog: result(vars.offset, vars.offset === 40 ? 21 : 20) },
      },
    };
  });
  const data = await loadProducts({ params: new URLSearchParams("page=3") });
  expect(data).toMatchObject({ page: 1, pages: 1, total: 20 });
  expect(data.items[0].id).toBe("p3");
  expect(
    delivery.mock.calls
      .filter(([, v]) => v.modelSlug === "product")
      .map(([, v]) => v.offset),
  ).toEqual([40, 20, 0]);
});

it("asks to narrow a branch if neither brand nor category counts fit", async () => {
  mockLargeBrandSet();
  const params = new URLSearchParams("brand=brand-250&brand=brand-12&page=3");
  expect(await needsSubcategory(2, 251, params, "it")).toBe(true);
  expect(await needsSubcategory(1, 251, params, "it")).toBe(false);
  expect(await needsSubcategory(2, 250, params, "it")).toBe(false);
  params.delete("brand");
  params.append("brand", "brand-250");
  expect(await needsSubcategory(2, 251, params, "it")).toBe(false);
  expect(await needsSubcategory(251, 251, params, "it")).toBe(true);
});
