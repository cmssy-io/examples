import { expect, it, vi } from "vitest";
import { loadCatalog, loadProducts, loadProductBySlug } from "./catalog";

const queryScoped = vi.hoisted(() => vi.fn());
vi.mock("../../cmssy.config", () => ({ cmssy: {} }));
vi.mock("@cmssy/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@cmssy/core")>()),
  createCmssyClient: () => ({ queryScoped }),
}));
vi.mock("./site", () => ({
  fetchShopSettings: async () => ({ tax: null, lowStockThreshold: 2 }),
  fetchProductRoles: async () => null,
}));

function page(...items: unknown[]) {
  return {
    public: {
      model: { records: { items, total: items.length, hasMore: false } },
    },
  };
}
const part = { id: "p", data: { title: "Bearing", sku: "BRG", brand: "b" } };
const brand = { id: "b", data: { name: "SKF", slug: "skf" } };

it("evicts a failed brand read and retries it without refetching products", async () => {
  queryScoped
    .mockReset()
    .mockResolvedValueOnce(page(part))
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page(brand));
  const partial = await loadCatalog("en");
  expect(partial.brandsAvailable).toBe(false);
  expect(partial.items[0]?.brand).toBeNull();
  expect(queryScoped.mock.calls[1]?.[2].signal).toBeInstanceOf(AbortSignal);
  const retry = await loadCatalog("en");
  expect(retry.brandsAvailable).toBe(true);
  expect(retry.items[0]?.brand?.name).toBe("SKF");
  expect(queryScoped.mock.calls.map((call) => call[1].modelSlug)).toEqual([
    "product",
    "brand",
    "brand",
  ]);
});

it("refreshes the index when a later listing references a new brand", async () => {
  queryScoped
    .mockReset()
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page(part))
    .mockResolvedValueOnce(page(brand));
  expect(
    (await loadProducts({ locale: "pl", categoryId: "empty" })).items,
  ).toEqual([]);
  expect((await loadCatalog("pl")).items[0]?.brand?.name).toBe("SKF");
  queryScoped.mockResolvedValueOnce(
    page({ ...part, variantCount: 0, variants: [] }),
  );
  expect((await loadProductBySlug("part", "pl"))?.brand?.name).toBe("SKF");
  expect(queryScoped).toHaveBeenCalledTimes(5);
});

it("rejects missing responses and caches a genuinely empty catalog", async () => {
  queryScoped.mockReset().mockResolvedValue(null);
  await expect(loadCatalog("no")).rejects.toThrow(
    "Missing or repeated catalog page",
  );
  queryScoped.mockReset().mockResolvedValue(page());
  expect(await loadCatalog("no")).toEqual({ items: [], brandsAvailable: true });
  await loadCatalog("no");
  expect(queryScoped).toHaveBeenCalledTimes(2);
});

it("refreshes a missing brand for a detail page and shares it with the list", async () => {
  queryScoped
    .mockReset()
    .mockResolvedValueOnce(page({ ...part, data: { title: "Other" } }))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page({ ...part, variantCount: 0, variants: [] }))
    .mockResolvedValueOnce(page(brand))
    .mockResolvedValueOnce(page(part));
  await loadProducts({ locale: "de", categoryId: "other" });
  expect((await loadProductBySlug("part", "de"))?.brand?.name).toBe("SKF");
  expect((await loadCatalog("de")).items[0]?.brand?.name).toBe("SKF");
  expect(queryScoped).toHaveBeenCalledTimes(5);
});

it("shares one refresh for concurrent listings with a new brand", async () => {
  queryScoped
    .mockReset()
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(page());
  await loadProducts({ locale: "fr", categoryId: "empty" });
  queryScoped
    .mockReset()
    .mockImplementation(async (_, { modelSlug }) =>
      page(modelSlug === "brand" ? brand : part),
    );
  const results = await Promise.all(
    ["a", "b"].map((categoryId) => loadProducts({ locale: "fr", categoryId })),
  );
  expect(results.map((x) => x.items[0]?.brand?.name)).toEqual(["SKF", "SKF"]);
  expect(
    queryScoped.mock.calls.filter((call) => call[1].modelSlug === "brand"),
  ).toHaveLength(1);
});

it("remembers unpublished references across alternating product reads", async () => {
  let scans = 0;
  queryScoped
    .mockReset()
    .mockImplementation(async (_, { modelSlug, filter }) => {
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
