import { beforeEach, expect, it, vi } from "vitest";
import { loadListing } from "./listing";
import { loadMegaMenu, menuPreview } from "../cmssy/load-mega";
import {
  localizedProductNames,
  loadProductSlugs,
  loadCategories,
  loadBrandIndex,
  loadProducts,
  loadProductBySlug,
} from "./catalog";

const read = vi.hoisted(() => vi.fn());
const catalog = vi.hoisted(() => vi.fn());
vi.mock("./gateway", () => ({
  client: {
    commerce: {
      products: { catalog, list: (options: unknown) => read(options) },
    },
    records: {
      list: (modelSlug: string, options: object) =>
        read({ modelSlug, ...options }),
    },
    graphql: {
      query: async (_query: unknown, variables: object) => ({
        public: {
          model: {
            ["ids" in variables ? "recordsByIds" : "records"]:
              await read(variables),
          },
        },
      }),
    },
  },
}));
vi.mock("./site", () => ({
  fetchShopSettings: async () => ({
    tax: null,
    lowStockThreshold: 2,
    currency: "JPY",
  }),
  fetchProductRoles: async () => null,
  resolveSiteLocales: async () => ({ locales: ["menu"] }),
}));

function page(...items: unknown[]) {
  return { items, total: items.length, hasMore: false };
}
beforeEach(() => {
  catalog.mockReset().mockImplementation(async (options) => {
    const page = await read(options);
    return pricedPage(page.items, page.total);
  });
});

const part = { id: "p", data: { title: "Bearing", sku: "BRG", brand: "b" } };
const brand = { id: "b", data: { name: "SKF", slug: "skf" } };

it("requests localized category rows and leaves default-language fallback to delivery", async () => {
  read.mockReset().mockResolvedValue(
    page(
      {
        id: "c",
        data: { name: " Łożyska ", description: " Części ", parent: "parts" },
      },
      { id: "other", data: { name: " ", description: "" } },
    ),
  );
  expect(await loadCategories("pl")).toMatchObject([
    { name: "Łożyska", description: "Części", parentId: "parts" },
    { name: "Unnamed", description: null, parentId: null },
  ]);
  expect(read.mock.calls[0]?.[0]).toMatchObject({
    modelSlug: "category",
    locale: "pl",
    translations: "localized",
    sort: { sortOrder: "asc" },
  });
  await loadCategories();
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1]?.[0]).toMatchObject({
    modelSlug: "category",
    translations: "localized",
    locale: undefined,
  });
});

it("evicts a failed brand read and retries it on the next product page", async () => {
  read
    .mockReset()
    .mockResolvedValueOnce(page(part))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page(part))
    .mockResolvedValueOnce(page(brand));
  const partial = await loadProducts({ locale: "en" });
  expect(partial.brandsAvailable).toBe(false);
  expect(partial.items[0]?.brand).toBeNull();
  expect(read.mock.calls[1]?.[0].signal).toBeInstanceOf(AbortSignal);
  const retry = await loadProducts({ locale: "en" });
  expect(retry.brandsAvailable).toBe(true);
  expect(retry.items[0]?.brand?.name).toBe("SKF");
  expect(read.mock.calls.map((call) => call[0].modelSlug)).toEqual([
    "product",
    "brand",
    "product",
    "brand",
  ]);
  expect(read.mock.calls[0]?.[0]).toMatchObject({
    locale: "en",
    limit: 20,
  });
  expect(read.mock.calls[3]?.[0]).toMatchObject({
    sort: { name: "asc" },
    translations: "localized",
    locale: "en",
  });
});

it("refreshes the index when a later listing references a new brand", async () => {
  read
    .mockReset()
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page(part))
    .mockResolvedValueOnce(page(brand));
  expect(
    (await loadProducts({ locale: "pl", categoryId: "empty" })).items,
  ).toEqual([]);
  expect((await loadProducts({ locale: "pl" })).items[0]?.brand?.name).toBe(
    "SKF",
  );
  read.mockResolvedValueOnce(page({ ...part, variantCount: 0, variants: [] }));
  expect((await loadProductBySlug("part", "pl"))?.brand?.name).toBe("SKF");
  expect(read).toHaveBeenCalledTimes(5);
});

it("rejects missing sitemap pages and accepts a genuinely empty catalog", async () => {
  read.mockReset().mockResolvedValue(null);
  await expect(loadProductSlugs("no")).rejects.toThrow(
    "Missing or repeated catalog page",
  );
  read.mockReset().mockResolvedValue(page());
  expect(await loadProductSlugs("no")).toEqual([]);
});

it("follows sitemap cursors on both verification passes", async () => {
  const next = vi.fn().mockResolvedValue({
    ...page({ ...part, id: "p2", data: { slug: "other" } }),
    total: 2,
  });
  read
    .mockReset()
    .mockResolvedValue({ ...page(part), total: 2, hasMore: true, next });
  expect(await loadProductSlugs("no")).toEqual(["p", "other"]);
  expect(next).toHaveBeenCalledTimes(2);
  expect(read.mock.calls.map(([o]) => o.offset)).toEqual([
    undefined,
    undefined,
  ]);
});

it("refreshes a missing brand for a detail page and shares it with the list", async () => {
  read
    .mockReset()
    .mockResolvedValueOnce(page({ ...part, data: { title: "Other" } }))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page({ ...part, variantCount: 0, variants: [] }))
    .mockResolvedValueOnce(page(brand))
    .mockResolvedValueOnce(page(part));
  await loadProducts({ locale: "de", categoryId: "other" });
  expect((await loadProductBySlug("part", "de"))?.brand?.name).toBe("SKF");
  expect((await loadProducts({ locale: "de" })).items[0]?.brand?.name).toBe(
    "SKF",
  );
  expect(read).toHaveBeenCalledTimes(5);
});

it("shares one refresh for concurrent listings with a new brand", async () => {
  read.mockReset().mockResolvedValueOnce(page()).mockResolvedValueOnce(page());
  await loadProducts({ locale: "fr", categoryId: "empty" });
  read
    .mockReset()
    .mockImplementation(async ({ modelSlug }) =>
      page(modelSlug === "brand" ? brand : part),
    );
  const results = await Promise.all(
    ["a", "b"].map((categoryId) => loadProducts({ locale: "fr", categoryId })),
  );
  expect(results.map((x) => x.items[0]?.brand?.name)).toEqual(["SKF", "SKF"]);
  expect(
    read.mock.calls.filter((call) => call[0].modelSlug === "brand"),
  ).toHaveLength(1);
});

it("remembers unpublished references across alternating product reads", async () => {
  let scans = 0;
  read.mockReset().mockImplementation(async ({ modelSlug, filter }) => {
    if (modelSlug === "brand") {
      scans++;
      return page();
    }
    return page({
      ...part,
      data: { ...part.data, brand: filter.slug },
      variantCount: 0,
      variants: [],
    });
  });
  for (const slug of ["x", "y", "x", "y"]) {
    expect((await loadProductBySlug(slug, "es"))?.brand).toBeNull();
  }
  expect(scans).toBe(2);
});

function pricedPage(records: unknown[], total: number) {
  return {
    items: records.map((record) => ({ record, price: { price: 250 } })),
    total,
    hasMore: false,
    nextChangeAt: null,
    serverTime: 123,
    facets: {
      values: { b: 42 },
      stock: { low: 3 },
      bins: [1, 2],
      ceiling: 500,
    },
  };
}

it.each([100, 10_000])(
  "reads one product page for %i matches, including header",
  async (total) => {
    const locale = "size-" + total;
    read.mockReset().mockImplementation(({ modelSlug }) => {
      if (modelSlug === "brand") return page(brand);
      if (modelSlug === "category")
        return page(
          { id: "c", data: { name: "Parts", slug: "parts" } },
          { id: "child", data: { parent: "c" } },
        );
      throw Error("Unexpected full product scan");
    });
    catalog.mockReset().mockImplementation(({ offset, limit }) => ({
      ...pricedPage(
        Array.from({ length: limit }, (_, i) => ({
          ...part,
          id: "product-" + (offset + i),
        })),
        total,
      ),
      hasMore: offset + limit < total,
    }));
    const [menu, listing] = await Promise.all([
      loadMegaMenu(locale),
      loadListing(
        "parts",
        locale,
        new URLSearchParams(
          "page=2&brand=b&brand=skf&stock=in&stock=low&q=BRG&min=105&max=300&sort=-price",
        ),
      ),
    ]);
    expect(menu.map((c) => c.id)).toEqual(["c", "child"]);
    expect(catalog).toHaveBeenCalledTimes(1);
    expect(catalog.mock.calls[0]?.[0]).toMatchObject({
      modelSlug: "product",
      locale,
      offset: 20,
      limit: 20,
      search: "BRG",
      priceMin: 105,
      priceMax: 300,
      sort: "-price",
      stockStates: ["in", "low"],
      scope: { field: "category", values: ["c", "child"] },
      facet: { field: "brand", values: ["b"], labels: { b: "SKF" } },
    });
    if (!listing || listing.chooseCategory)
      throw new Error("Missing product page");
    expect(listing.products.map((p) => p.id)).toEqual(
      Array.from({ length: 20 }, (_, i) => "product-" + (20 + i)),
    );
    expect(listing).toMatchObject({
      total,
      page: 2,
      pages: total / 20,
      serverTime: 123,
      facets: {
        values: { skf: 42 },
        stock: { low: 3 },
        bins: [1, 2],
        ceiling: 500,
      },
    });
  },
);

it("requests the last page once for a stale URL and accepts an empty result", async () => {
  read
    .mockReset()
    .mockImplementation(({ modelSlug }) =>
      modelSlug === "brand" ? page(brand) : page(),
    );
  catalog
    .mockReset()
    .mockImplementation(({ offset }) =>
      pricedPage(offset === 20 ? [part] : [], 21),
    );
  const result = await loadListing(
    "all",
    "stale",
    new URLSearchParams("page=6"),
  );
  expect(result).toMatchObject({ page: 2, pages: 2, products: [{ id: "p" }] });
  expect(catalog.mock.calls.map(([o]) => o.offset)).toEqual([100, 20]);
  catalog.mockReset().mockResolvedValue(pricedPage([], 0));
  expect(
    await loadListing("all", "stale", new URLSearchParams("page=4")),
  ).toMatchObject({
    page: 1,
    total: 0,
    products: [],
  });
  expect(catalog).toHaveBeenCalledTimes(1);
});

it("reads only the selected branch for an open menu and returns navigation fields", async () => {
  read
    .mockReset()
    .mockImplementation(({ modelSlug }) =>
      modelSlug === "brand"
        ? page(brand)
        : page(
            { id: "c", data: { name: "Parts", slug: "parts" } },
            { id: "child", data: { parent: "c" } },
          ),
    );
  catalog.mockReset().mockResolvedValue(pricedPage([part], 10_000));
  const results = await menuPreview(
    new Request("https://example.test/api/menu?locale=menu&category=c"),
  );
  expect(catalog.mock.calls.map(([o]) => o)).toMatchObject([
    {
      locale: "menu",
      limit: 8,
      scope: { field: "category", values: ["c", "child"] },
    },
  ]);
  expect(await results.json()).toEqual({
    count: 10_000,
    lines: [{ slug: "p", title: "Bearing" }],
    image: null,
    brands: [{ id: "b", name: "SKF", slug: "skf" }],
  });
});

it("requests a bounded product grid for the configured category and sort", async () => {
  read.mockReset().mockResolvedValue(page(brand));
  catalog.mockReset().mockResolvedValue(pricedPage([part], 10_000));
  const data = await loadProducts({
    locale: "grid",
    categoryId: "c",
    sort: "price",
    limit: 8,
  });
  expect(catalog.mock.calls.map(([o]) => o)).toMatchObject([
    {
      locale: "grid",
      limit: 8,
      filter: { category: "c" },
      sort: "price",
    },
  ]);
  expect(data.items.map((item) => item.id)).toEqual(["p"]);
  expect(data.items[0]).not.toHaveProperty("variants");
});

it("stops deep paging at the API boundary and shows the true total", async () => {
  read.mockReset().mockResolvedValue(page());
  catalog.mockReset().mockResolvedValue(pricedPage([part], 40_000));
  const result = await loadListing(
    "all",
    "large",
    new URLSearchParams("page=900&q=" + "a".repeat(300)),
  );
  expect(catalog.mock.calls.map(([o]) => o)).toMatchObject([
    { offset: 10_000, limit: 20, search: "a".repeat(256) },
  ]);
  expect(result).toMatchObject({
    page: 501,
    pages: 501,
    total: 40_000,
    limited: true,
  });
});

it("asks shoppers to choose a smaller branch instead of dropping category IDs", async () => {
  read.mockReset().mockImplementation(({ modelSlug }) =>
    modelSlug === "brand"
      ? page(brand)
      : page(
          { id: "c", data: { name: "Parts", slug: "parts" } },
          ...Array.from({ length: 250 }, (_, i) => ({
            id: "child-" + i,
            data: { parent: "c" },
          })),
        ),
  );
  catalog.mockReset().mockResolvedValue(pricedPage([], 0));
  const result = await loadListing("parts", "wide", new URLSearchParams());
  expect(catalog).not.toHaveBeenCalled();
  expect(result?.categories).toHaveLength(250);
  expect(result?.chooseCategory).toBe(true);
});

it("keeps SKU search and card names when brand labels exceed the API limit", async () => {
  read.mockReset().mockImplementation(({ modelSlug }) =>
    modelSlug === "brand"
      ? page(
          brand,
          ...Array.from({ length: 250 }, (_, i) => ({
            id: "b-" + i,
            data: { name: "Other", slug: "brand-" + i },
          })),
        )
      : page(),
  );
  catalog.mockReset().mockResolvedValue(pricedPage([part], 1));
  const result = await loadListing(
    "all",
    "brand-limit",
    new URLSearchParams("q=BRG"),
  );
  expect(catalog.mock.calls.map(([o]) => o)).toMatchObject([
    { search: "BRG", facet: undefined },
  ]);
  expect(result).toMatchObject({
    brandsAvailable: false,
    products: [{ brand: { slug: "skf" } }],
  });
});

it("refreshes a warm brand dictionary on a new listing reference and reuses the updated labels", async () => {
  let published = false;
  read
    .mockReset()
    .mockImplementation(({ modelSlug }) =>
      modelSlug === "brand" && published ? page(brand) : page(),
    );
  await loadBrandIndex("fresh", []);
  published = true;
  catalog.mockReset().mockResolvedValue(pricedPage([part], 1));
  const result = await loadListing("all", "fresh", new URLSearchParams());
  expect(result).toMatchObject({
    brandOptions: [{ name: "SKF", slug: "skf" }],
    products: [{ brand: { name: "SKF" } }],
    facets: { values: { skf: 42 } },
  });
  await loadListing("all", "fresh", new URLSearchParams("q=SKF&brand=skf"));
  expect(catalog.mock.calls.map(([o]) => o.facet.labels)).toEqual([
    {},
    { b: "SKF" },
  ]);
  expect(read.mock.calls.filter(([o]) => o.modelSlug === "brand")).toHaveLength(
    2,
  );
});

it.each([0, 20, 45])(
  "recalculates the final total and page after corrective reads with %i matches",
  async (total) => {
    read
      .mockReset()
      .mockImplementation(({ modelSlug }) =>
        modelSlug === "brand" ? page(brand) : page(),
      );
    catalog
      .mockReset()
      .mockResolvedValueOnce(pricedPage([], 21))
      .mockResolvedValueOnce(pricedPage(total > 20 ? [part] : [], total))
      .mockResolvedValueOnce(pricedPage([part], total));
    const result = await loadListing(
      "all",
      "deleted-" + total,
      new URLSearchParams("page=3"),
    );
    expect(result).toMatchObject({
      page: total > 20 ? 2 : 1,
      pages: Math.max(1, Math.ceil(total / 20)),
      total,
      products: total ? [{ id: "p" }] : [],
    });
    expect(catalog.mock.calls.map(([o]) => o.offset)).toEqual(
      total === 20 ? [40, 20, 0] : [40, 20],
    );
  },
);

it("respects selected brands in oversized dictionaries without requesting all brand facets", async () => {
  read.mockReset().mockImplementation(({ modelSlug }) =>
    modelSlug === "brand"
      ? page(
          brand,
          ...Array.from({ length: 250 }, (_, i) => ({
            id: "b-" + i,
            data: { name: "Other", slug: "brand-" + i },
          })),
        )
      : page(
          { id: "parent", data: { name: "Parts", slug: "parts" } },
          { id: "leaf", data: { parent: "parent" } },
        ),
  );
  catalog.mockReset().mockResolvedValue(pricedPage([part], 1));
  const result = await loadListing(
    "parts",
    "oversize",
    new URLSearchParams("brand=skf"),
  );
  expect(catalog.mock.calls[0]?.[0]).toMatchObject({
    filter: { brand: "b" },
    scope: { field: "category", values: ["parent", "leaf"] },
    facet: { field: "brand", labels: { b: "SKF" } },
  });
  expect(result).toMatchObject({
    brandsAvailable: true,
    filters: { brands: ["skf"] },
    brandOptions: [{ name: "SKF", slug: "skf" }],
    products: [{ brand: { slug: "skf" } }],
  });
  await loadListing(
    "all",
    "oversize",
    new URLSearchParams("brand=b&brand=brand-2"),
  );
  expect(catalog.mock.calls[1]?.[0]).toMatchObject({
    scope: { field: "brand", values: ["b", "b-2"] },
    facet: { field: "brand", labels: { b: "SKF", "b-2": "Other" } },
  });
  const nested = await loadListing(
    "parts",
    "oversize",
    new URLSearchParams("brand=b&brand=brand-2"),
  );
  expect(catalog.mock.calls[2]?.[0]).toMatchObject({
    scope: { field: "brand", values: ["b", "b-2"] },
    facet: { field: "category", values: ["parent", "leaf"] },
  });
  expect(nested).toMatchObject({
    chooseCategory: false,
    filters: { brands: ["skf", "brand-2"] },
    facets: { values: null },
  });
});

it("repeats a brand search once when a page reveals new labels", async () => {
  let published = false;
  read
    .mockReset()
    .mockImplementation(({ modelSlug }) =>
      modelSlug === "brand" && published ? page(brand) : page(),
    );
  await loadBrandIndex("brand-search", []);
  published = true;
  const first = { ...part, data: { ...part.data, title: "SKF Bearing" } };
  const second = {
    ...part,
    id: "second",
    data: { ...part.data, title: "6205 Bearing" },
  };
  catalog.mockReset().mockImplementation(({ facet }) => {
    const matches = facet.labels.b === "SKF" ? [first, second] : [first];
    const result = pricedPage(matches, matches.length);
    result.facets.values.b = matches.length;
    return result;
  });
  const result = await loadListing(
    "all",
    "brand-search",
    new URLSearchParams("q=SKF"),
  );
  expect(result).toMatchObject({
    total: 2,
    products: [{ title: "SKF Bearing" }, { title: "6205 Bearing" }],
    facets: { values: { skf: 2 } },
  });
  expect(catalog.mock.calls.map(([o]) => o.facet.labels)).toEqual([
    {},
    { b: "SKF" },
  ]);
});

it("reads distinct cart ids in localized batches of 50 and skips missing titles", async () => {
  const ids = Array.from({ length: 51 }, (_, i) => String(i));
  read
    .mockReset()
    .mockResolvedValueOnce([
      { id: "0", data: { title: "Łożysko" } },
      { id: "1", data: {} },
      { id: "2", data: { title: " " } },
      { id: "3", data: { title: { en: "Bearing" } } },
    ])
    .mockResolvedValueOnce([{ id: "50", data: { title: "Trójnik" } }]);
  expect(await localizedProductNames("pl", [...ids, "0"])).toEqual({
    "0": "Łożysko",
    "50": "Trójnik",
  });
  expect(read.mock.calls).toEqual([
    [{ locale: "pl", ids: ids.slice(0, 50) }],
    [{ locale: "pl", ids: ["50"] }],
  ]);
});

it("reads a yen price as whole yen", async () => {
  read.mockReset().mockResolvedValue(
    page({
      ...part,
      data: { ...part.data, price: 1000 },
      variantCount: 0,
      variants: [],
    }),
  );
  expect((await loadProductBySlug("part", "en"))?.price).toBe(1000);
});
