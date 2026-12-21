import { describe, expect, it, vi } from "vitest";
import {
  categoryPath,
  narrowCategoryPath,
  channelPrice,
  listingFilters,
  listingProduct,
  listingQuery,
  priceInput,
  toggle,
  schedulePriceRefresh,
  navigateListing,
  type ListingProduct,
} from "./listing";
import type { Product } from "./catalog";

function part(
  id: string,
  brand: string,
  fromPrice: number,
  stock: number | null,
): ListingProduct {
  return {
    id,
    path: `/catalog/bearings/${id}`,
    title: "Łożysko " + id,
    sku: "BRG-" + id,
    brand: { id: brand, name: brand.toUpperCase(), slug: brand },
    unit: "pcs",
    image: null,
    gallery: [],
    available: stock,
    lowStockThreshold: 10,
    fromPrice,
    tiers: [],
    hasVariants: false,
  };
}

const parts = [
  part("6204", "skf", 2910, 100),
  part("6205", "fag", 2875, 5),
  part("6206", "nsk", 1340, 0),
  part("6207", "skf", 3600, null),
];
const query = (s: string) => listingFilters(new URLSearchParams(s), 100);

describe("product listing", () => {
  it("combines selections within and across groups before paging", () => {
    const data = query("brand=fag&brand=skf&stock=in&stock=low&sort=price");
    expect(data.sort).toBe("price");
    expect(data.brands).toEqual(["fag", "skf"]);
    expect(data.stocks).toEqual(["in", "low"]);
  });

  it("refreshes on server time even when the buyer's clock is fast and search is active", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const draft = { current: "page=2&brand=skf" };
    const router = { replace: vi.fn(), push: vi.fn() };
    vi.stubGlobal("window", {
      location: { pathname: "/pl/c/all", search: "?page=2&brand=skf" },
    });
    vi.stubGlobal("document", { getElementById: () => null });
    try {
      const serverTime = Date.parse("2026-12-15T09:59:59Z");
      vi.setSystemTime(serverTime + 30_000);
      schedulePriceRefresh("2026-12-15T10:00:00Z", serverTime, refresh);
      vi.advanceTimersByTime(999);
      expect(refresh).not.toHaveBeenCalled();
      navigateListing(router, draft, { q: "6" }, true);
      vi.advanceTimersByTime(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      navigateListing(router, draft, { q: "6204" }, true);
      expect(router.replace).toHaveBeenLastCalledWith(
        "/pl/c/all?brand=skf&q=6204",
        { scroll: false },
      );
      vi.advanceTimersByTime(1000);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("refreshes immediately after Back restores a snapshot past its price deadline", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    try {
      const serverTime = Date.parse("2026-12-15T09:59:50Z");
      const change = "2026-12-15T10:00:00Z";
      vi.setSystemTime(serverTime - 30_000);
      const leave = schedulePriceRefresh(change, serverTime, refresh);
      vi.advanceTimersByTime(2000);
      leave?.();
      vi.advanceTimersByTime(13_000);
      expect(refresh).not.toHaveBeenCalled();
      schedulePriceRefresh(change, serverTime, refresh);
      vi.advanceTimersByTime(0);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("handles long, cancelled and expired price schedules", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    try {
      const month = 30 * 24 * 60 * 60 * 1000;
      const at = (ms: number) => new Date(Date.now() + ms).toISOString();
      schedulePriceRefresh(null, Date.now(), refresh);
      schedulePriceRefresh("invalid", Date.now(), refresh);
      const cancel = schedulePriceRefresh(at(500), Date.now(), refresh);
      cancel?.();
      schedulePriceRefresh(at(month), Date.now(), refresh);
      vi.advanceTimersByTime(month - 1);
      expect(refresh).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(refresh).toHaveBeenCalledTimes(1);
      schedulePriceRefresh(at(-500), Date.now(), refresh);
      vi.runOnlyPendingTimers();
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps minor unit bounds in GraphQL Int range and preserves zero", () => {
    expect(query("min=28,75&max=29.1&sort=-price")).toMatchObject({
      min: 2875,
      max: 2910,
      sort: "-price",
    });
    expect(query("min=bad&max=Infinity")).toMatchObject({
      min: null,
      max: null,
    });
    expect(query("min=21474837&max=0")).toMatchObject({ min: null, max: 0 });
  });

  it("only flags channel price changes on a page with a channel-priced item", () => {
    const channel = {
      kind: "priced",
      badge: "channel",
      currency: "EUR",
      displayMode: "net",
      taxTreatmentKind: "standard",
    } as const;
    const items: ListingProduct[] = [
      { ...parts[0], pricing: { ...channel, badge: "company" } },
      { ...parts[1], pricing: channel },
    ];
    expect(channelPrice(items)).toEqual(channel);
    expect(channelPrice(items.slice(0, 1))).toBeUndefined();
    expect(channelPrice([])).toBeUndefined();
  });

  it("retains a zero after the decimal separator", () => {
    let draft = "";
    let url = "page=2";
    for (const key of "1.05") {
      const next = priceInput(draft + key)!;
      draft = next.value;
      url = listingQuery(url, { min: next.normalized });
    }
    expect(url).toBe("min=1.05");
    expect(query(url + "&max=12,01")).toMatchObject({ min: 105, max: 1201 });
  });

  it("keeps withheld prices out of the index and price controls", () => {
    const item = listingProduct({
      ...parts[0],
      price: 9999,
      tiers: [{ minQty: 4, price: 345 }],
      pricing: { kind: "withheld", reason: "MEMBERS_ONLY" },
    } as Product);
    expect(item).not.toHaveProperty("price");
    expect(item.fromPrice).toBe(0);
    expect(item.tiers).toHaveLength(0);
    const data = listingFilters(
      new URLSearchParams("min=10&sort=-price"),
      100,
      false,
    );
    expect(data).toMatchObject({
      priceVisible: false,
      min: null,
      sort: "title",
    });
  });

  it("clears every dependent filter on category change but keeps display preferences", () => {
    const search =
      "q=bolt&brand=skf&brand=fag&min=12.50&max=95&stock=in&stock=low&page=3&sort=-price&view=list";
    expect(categoryPath("valves", "bearings", search)).toBe(
      "/c/valves?sort=-price&view=list",
    );
    expect(categoryPath("all", "bearings", search)).toBe(
      "/c/all?sort=-price&view=list",
    );
    expect(categoryPath("bearings", "bearings", search)).toBe(
      "/c/bearings?" + search,
    );
    expect(categoryPath("valves", "all", "brand=skf&stock=in")).toBe(
      "/c/valves",
    );
  });

  it("leaves a brand page without injecting its brand into a new category", () => {
    expect(categoryPath("all", null, "min=12&page=2")).toBe("/c/all");
    expect(categoryPath("valves", null, "brand=skf&stock=in&sort=price")).toBe(
      "/c/valves?sort=price",
    );
  });

  it("preserves other filters and drops stale pagination when refining", () => {
    const next = listingQuery("q=620&page=3&brand=skf&sort=price", {
      brand: toggle(["skf"], "fag"),
    });
    expect(next).toBe("q=620&sort=price&brand=skf&brand=fag");
    expect(listingQuery(next, { brand: toggle(["skf", "fag"], "skf") })).toBe(
      "q=620&sort=price&brand=fag",
    );
    expect(listingQuery("page=2", { view: "list" })).toBe("page=2&view=list");
  });
});

it("merges search and filter navigations before the router commits either URL", () => {
  const router = { replace: vi.fn(), push: vi.fn() };
  const draft = { current: "page=2" };
  vi.stubGlobal("window", {
    location: { pathname: "/pl/c/all", search: "?page=2" },
  });
  vi.stubGlobal("document", { getElementById: () => null });
  try {
    navigateListing(router, draft, { brand: ["skf"] });
    navigateListing(router, draft, { q: "bolt" }, true);
    expect(router.replace).toHaveBeenLastCalledWith(
      "/pl/c/all?brand=skf&q=bolt",
      { scroll: false },
    );
    navigateListing(router, draft, { stock: ["in"] });
    expect(router.push).toHaveBeenLastCalledWith(
      "/pl/c/all?brand=skf&q=bolt&stock=in",
      { scroll: false },
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps repeated filters but resets the page when narrowing an oversized branch", () => {
  expect(
    narrowCategoryPath("b/2", "brand=skf&brand=festo&page=3&stock=low"),
  ).toBe("/c/b%2F2?brand=skf&brand=festo&stock=low");
});
