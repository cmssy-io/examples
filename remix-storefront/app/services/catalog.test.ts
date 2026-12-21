import { expect, it, vi } from "vitest";
import {
  loadCatalog,
  loadCategories,
  loadProducts,
  loadProductBySlug,
} from "./catalog";

const read = vi.hoisted(() => vi.fn());
vi.mock("./gateway", () => ({
  client: {
    commerce: { products: { list: (options: unknown) => read(options) } },
    records: {
      list: (modelSlug: string, options: object) =>
        read({ modelSlug, ...options }),
    },
    graphql: {
      query: async (_query: unknown, variables: object) => ({
        public: { model: { records: await read(variables) } },
      }),
    },
  },
}));
vi.mock("./site", () => ({
  fetchShopSettings: async () => ({ tax: null, lowStockThreshold: 2 }),
  fetchProductRoles: async () => null,
}));

function page(...items: unknown[]) {
  return { items, total: items.length, hasMore: false };
}
const part = { id: "p", data: { title: "Bearing", sku: "BRG", brand: "b" } };
const brand = { id: "b", data: { name: "SKF", slug: "skf" } };

it("requests localized category rows and leaves default-language fallback to delivery", async () => {
  read
    .mockReset()
    .mockResolvedValue(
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

it("evicts a failed brand read and retries it without refetching products", async () => {
  read
    .mockReset()
    .mockResolvedValueOnce(page(part))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page(brand));
  const partial = await loadCatalog("en");
  expect(partial.brandsAvailable).toBe(false);
  expect(partial.items[0]?.brand).toBeNull();
  expect(read.mock.calls[1]?.[0].signal).toBeInstanceOf(AbortSignal);
  const retry = await loadCatalog("en");
  expect(retry.brandsAvailable).toBe(true);
  expect(retry.items[0]?.brand?.name).toBe("SKF");
  expect(read.mock.calls.map((call) => call[0].modelSlug)).toEqual([
    "product",
    "brand",
    "brand",
  ]);
  expect(read.mock.calls[0]?.[0]).toMatchObject({
    locale: "en",
    offset: 0,
    limit: 50,
  });
  expect(read.mock.calls[2]?.[0]).toMatchObject({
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
  expect((await loadCatalog("pl")).items[0]?.brand?.name).toBe("SKF");
  read.mockResolvedValueOnce(page({ ...part, variantCount: 0, variants: [] }));
  expect((await loadProductBySlug("part", "pl"))?.brand?.name).toBe("SKF");
  expect(read).toHaveBeenCalledTimes(5);
});

it("rejects missing responses and caches a genuinely empty catalog", async () => {
  read.mockReset().mockResolvedValue(null);
  await expect(loadCatalog("no")).rejects.toThrow(
    "Missing or repeated catalog page",
  );
  read.mockReset().mockResolvedValue(page());
  expect(await loadCatalog("no")).toEqual({ items: [], brandsAvailable: true });
  await loadCatalog("no");
  expect(read).toHaveBeenCalledTimes(2);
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
  expect((await loadCatalog("de")).items[0]?.brand?.name).toBe("SKF");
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
