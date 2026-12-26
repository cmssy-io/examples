import { shopActionPath } from "./locale-path";
import { describe, expect, it, vi } from "vitest";
import {
  categoryPath,
  listingFilters,
  listingQuery,
  listingUpdates,
  listingPage,
  priceInput,
  toggle,
  refreshPrices,
} from "./listing";

const query = (s: string, factor = 100) =>
  listingFilters(
    new URLSearchParams(s),
    new Map([["ref-skf", { slug: "skf" }]]),
    factor,
  );

describe("product listing", () => {
  it("normalizes filters for the catalog and maps legacy brand IDs to slugs", () => {
    expect(
      query(
        "brand=ref-skf&brand=fag&brand=skf&stock=in&stock=low&stock=x&min=28,75&max=29.1&sort=-price&q=ŁOŻYSKO",
      ),
    ).toEqual({
      brands: ["skf", "fag"],
      stocks: ["in", "low"],
      min: 2875,
      max: 2910,
      sort: "-price",
      q: "ŁOŻYSKO",
      hasSearchTerms: true,
    });
    expect(query("min=bad&max=Infinity&sort=unknown")).toMatchObject({
      min: null,
      max: null,
      sort: "title",
    });
    expect(query("max=0").max).toBe(0);
  });

  it("rejects fractional and invalid pages and caps the server offset", () => {
    expect(
      ["-1", "1.5", "bad", "2", "999999"].map((page) => listingPage(page, 20)),
    ).toEqual([1, 1, 1, 2, 501]);
  });

  it("refreshes on the scheduled price change using server time and cancels on navigation", () => {
    const reload = vi.fn();
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      location: { reload },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    try {
      const cleanup = refreshPrices(new Date(3500).toISOString(), 3000);
      refreshPrices(new Date(3200).toISOString(), 3000)?.();
      vi.advanceTimersByTime(499);
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(reload).toHaveBeenCalledTimes(1);
      cleanup?.();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("retains a zero after the decimal separator", () => {
    let draft = "";
    let url = "page=2";
    for (const key of "1.05") {
      const next = priceInput(draft + key, 100)!;
      draft = next.value;
      url = listingQuery(url, { min: next.normalized });
    }
    expect(url).toBe("min=1.05");
    expect(query(url + "&max=12,01")).toMatchObject({ min: 105, max: 1201 });
  });

  it("reads price bounds in the minor units of the currency", () => {
    expect(query("min=500&max=1000", 1)).toMatchObject({ min: 500, max: 1000 });
    expect(query("min=1.5&max=2", 1000)).toMatchObject({
      min: 1500,
      max: 2000,
    });
    expect(priceInput("30000000", 1)).not.toBeNull();
    expect(priceInput("30000000", 100)).toBeNull();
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

it("recognizes localized quick order and account URLs", () => {
  const locales = { defaultLocale: "en", locales: ["en", "pl"] };
  expect(shopActionPath("/pl/quick-order/?ref=home#start", locales)).toBe(
    "/quick-order",
  );
  expect(shopActionPath("/pl/account", locales)).toBe("/account");
  expect(shopActionPath("https://example.com/quick-order", locales)).toBe(
    "https://example.com/quick-order",
  );
});

it("merges pending listing changes across blur, stock and multiple brand clicks", () => {
  const update = listingUpdates(
    "page=3&sort=price&brand=ref-skf",
    query("brand=ref-skf"),
  );
  expect(update({ min: "1.05" })).toBe("sort=price&brand=ref-skf&min=1.05");
  expect(update({ toggle: "stock", value: "in" })).toBe(
    "sort=price&brand=ref-skf&min=1.05&stock=in",
  );
  update({ toggle: "brand", value: "fag" });
  expect(update({ toggle: "brand", value: "nsk" })).toBe(
    "sort=price&min=1.05&stock=in&brand=skf&brand=fag&brand=nsk",
  );
  update({ brand: [] });
  expect(update({ toggle: "brand", value: "nsk" })).toBe(
    "sort=price&min=1.05&stock=in&brand=nsk",
  );
});
