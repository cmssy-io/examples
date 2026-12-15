import { expect, it, vi } from "vitest";
import { loadCatalog, loadProducts } from "./catalog";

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
