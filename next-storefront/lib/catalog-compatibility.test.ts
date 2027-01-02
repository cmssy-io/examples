import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { catalogFetch } from "./catalog-test-fetch";

const delivery = vi.fn();
const draft = { isEnabled: false };
vi.mock("next/headers", () => ({
  draftMode: async () => draft,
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
vi.stubEnv("NEXT_PUBLIC_CMSSY_COMPATIBILITY_MODEL", "phones");
afterAll(() => vi.unstubAllEnvs());
const { loadProducts } = await import("./catalog");
const { clearListingFilters, listingQuery } = await import("./listing");

const LAST_PHONE = "0000000000000000000000fa";
const PHONES = Array.from({ length: 251 }, (_, i) => ({
  id: i.toString(16).padStart(24, "0"),
  data: { name: "Phone " + i },
}));
const record = {
  id: "a".repeat(24),
  data: {
    name: "Etui QA",
    sku: "ETUI-2",
    price: 10,
    inventory: 2,
    compatible: [PHONES[0].id, LAST_PHONE],
  },
  available: 2,
  variantCount: 0,
  variants: [],
  variantPriceRange: null,
};
const listing = (locale: string, search = "") =>
  loadProducts({ locale, params: new URLSearchParams(search) });
const calls = (model: string) =>
  delivery.mock.calls.filter(([, vars]) => vars.modelSlug === model);
let phones = PHONES;

beforeEach(() => {
  phones = PHONES;
  draft.isEnabled = false;
  delivery.mockReset();
  delivery.mockImplementation((_query, vars) => {
    if (vars.modelSlug === "phones") {
      const start = Number(vars.after ?? vars.offset ?? 0);
      const items = phones.slice(start, start + vars.limit);
      const end = start + items.length;
      return {
        public: {
          model: {
            records: {
              items,
              total: phones.length,
              hasMore: end < phones.length,
              nextCursor: String(end),
            },
          },
        },
      };
    }
    const selected = vars.filter?.compatible;
    const matches = !selected || record.data.compatible.includes(selected);
    return {
      public: {
        pricing: {
          catalog: {
            items: matches && vars.offset < 41 ? [{ record, price: null }] : [],
            total: matches ? 41 : 0,
            hasMore: matches && vars.offset + vars.limit < 41,
            facets: { stock: {}, values: {}, bins: [], ceiling: 10 },
          },
        },
      },
    };
  });
});

it("filters the starter catalogue by a device beyond the first dictionary pages", async () => {
  const page = await listing(
    "pl",
    `compatible=${LAST_PHONE}&stock=low&q=ETUI&page=2`,
  );
  expect(calls("phones").map(([, vars]) => [vars.after, vars.limit])).toEqual([
    [undefined, 50],
    ["50", 50],
    ["100", 50],
    ["150", 50],
    ["200", 50],
    ["250", 50],
  ]);
  expect(page.devices.size).toBe(251);
  expect(page.devices.get(LAST_PHONE)).toBe("Phone 250");
  const products = calls("products-2");
  expect(products).toHaveLength(1);
  expect(products[0][0]).toContain("ProductCatalog");
  expect(products[0][1]).toMatchObject({
    filter: { compatible: LAST_PHONE },
    stockStates: ["low"],
    search: "ETUI",
    offset: 20,
    limit: 20,
  });
  expect(page).toMatchObject({ page: 2, pages: 3, total: 41 });
  expect(page.items).toMatchObject([{ id: record.id, title: "Etui QA" }]);
});

it("does not drop an unavailable phone filter when correcting a stale page", async () => {
  const page = await listing("en", "page=4&compatible=" + "f".repeat(24));
  expect(calls("products-2").map(([, vars]) => vars.filter)).toEqual([
    { compatible: "unknown" },
  ]);
  expect(page).toMatchObject({ items: [], total: 0, page: 1 });
});

it("isolates preview and translated phone names from the public dictionary", async () => {
  phones = [PHONES[0]];
  const label = async (locale: string) =>
    (await listing(locale)).devices.get(PHONES[0].id);
  expect(await label("no")).toBe("Phone 0");
  phones = [{ id: PHONES[0].id, data: { name: "Utkast" } }];
  draft.isEnabled = true;
  expect(await label("no")).toBe("Utkast");
  expect(calls("phones").at(-1)?.[1].previewSecret).toBe("x".repeat(16));
  draft.isEnabled = false;
  phones = [{ id: PHONES[0].id, data: { name: "Telefon" } }];
  expect(await label("de")).toBe("Telefon");
  expect(calls("phones").at(-1)?.[1]).toMatchObject({
    locale: "de",
    translations: "LOCALIZED",
  });
  expect(await label("no")).toBe("Phone 0");
  const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_001);
  try {
    expect(await label("no")).toBe("Telefon");
  } finally {
    later.mockRestore();
  }
});

it("keeps price and device filters when a page moves out of range", async () => {
  const page = await listing("it", `compatible=${LAST_PHONE}&min=10&page=5`);
  expect(page.page).toBe(3);
  const reads = calls("products-2").map(([, v]) => [
    v.offset,
    v.priceMin,
    v.filter.compatible,
  ]);
  expect(reads).toEqual([
    [80, 1000, LAST_PHONE],
    [40, 1000, LAST_PHONE],
  ]);
});

it("recovers after the API returns an empty page with more phones pending", async () => {
  delivery.mockImplementationOnce(() => ({
    public: { model: { records: { items: [], total: 251, hasMore: true } } },
  }));
  expect((await listing("sv")).devicesIncomplete).toBe(true);
  expect((await listing("sv")).devices.size).toBe(251);
});

it("keeps the storefront available above 5000 devices without a partial picker", async () => {
  phones = Array.from({ length: 5000 }, (_, i) => ({
    id: String(i),
    data: { name: "Device " + i },
  }));
  expect((await listing("es")).devices.size).toBe(5000);
  phones.push({ id: "5000", data: { name: "Device 5000" } });
  delivery.mockClear();
  const result = await listing("fr");
  expect(result.devices.size).toBe(0);
  expect(result.devicesIncomplete).toBe(true);
  expect(result.items[0].id).toBe(record.id);
  expect(calls("phones")).toHaveLength(1);
});

it("does not cache a torn dictionary or offer ambiguous names", async () => {
  phones = [PHONES[0], PHONES[0]];
  expect((await listing("nl")).devices.size).toBe(0);
  phones = [
    PHONES[0],
    { ...PHONES[1], data: { name: " Phone 0 " } },
    PHONES[2],
  ];
  const result = await listing("nl");
  expect([...result.devices]).toEqual([[PHONES[2].id, "Phone 2"]]);
  expect(result.devicesIncomplete).toBe(true);
});

it("clears the device with the other filters but keeps it while paging", () => {
  const search = `compatible=${LAST_PHONE}&sort=-price&page=2`;
  expect(
    listingQuery(search, clearListingFilters),
    "Clearing filters must drop the device and stale page yet keep the sort preference.",
  ).toBe("sort=-price");
  expect(
    listingQuery(search, { page: "3" }),
    "Moving to another page must not lose the device, or page 3 shows unfiltered products.",
  ).toBe(`compatible=${LAST_PHONE}&sort=-price&page=3`);
});
