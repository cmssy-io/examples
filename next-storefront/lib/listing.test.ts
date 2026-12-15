import { describe, expect, it, vi } from "vitest";
import {
  canReuseListing,
  channelPrice,
  filterListing,
  listingProduct,
  listingQuery,
  priceInput,
  toggle,
  updateListing,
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
const query = (s: string) => filterListing(parts, new URLSearchParams(s), 100);

describe("product listing", () => {
  it("combines selections within and across groups before paging", () => {
    const data = query("brand=fag&brand=skf&stock=in&stock=low&sort=price");
    expect(data.matches.map((p) => p.id)).toEqual(["6205", "6204"]);
    expect(data.brands).toEqual(["fag", "skf"]);
    expect(data.stocks).toEqual(["in", "low"]);
  });

  it("stops paging from memory at the price change boundary", () => {
    const change = "2026-12-15T10:00:00Z";
    const now = Date.parse(change);
    expect(canReuseListing(null, now)).toBe(true);
    expect(canReuseListing(change, now - 1)).toBe(true);
    expect(canReuseListing(change, now)).toBe(false);
    expect(canReuseListing(change, now + 1)).toBe(false);
    expect(canReuseListing("invalid", now)).toBe(false);
  });

  it("reloads expired prices for pagination, filters, sorting and search", () => {
    const location = {
      pathname: "/pl/c/all",
      search: "?page=2&brand=skf",
      assign: vi.fn(),
      replace: vi.fn(),
    };
    vi.stubGlobal("window", { location });
    vi.stubGlobal("document", {
      getElementById: () => ({
        dataset: { priceChangeAt: "2000-01-01T10:00:00Z" },
      }),
    });
    try {
      updateListing({ page: "3" });
      updateListing({ max: "12" }, true);
      updateListing({ sort: "price" });
      updateListing({ q: "6204" }, true);
      expect(location.assign.mock.calls).toEqual([
        ["/pl/c/all?brand=skf&page=3"],
        ["/pl/c/all?brand=skf&sort=price"],
      ]);
      expect(location.replace.mock.calls).toEqual([
        ["/pl/c/all?brand=skf&max=12"],
        ["/pl/c/all?brand=skf&q=6204"],
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("counts possible alternatives using the other active filters", () => {
    const data = query("brand=skf&stock=low&min=28");
    expect(data.matches).toHaveLength(0);
    expect([...data.brandCounts]).toEqual([["fag", 1]]);
    expect([...data.stockCounts]).toEqual([["in", 1]]);
    expect(query("stock=out").matches.map((p) => p.id)).toEqual(["6206"]);
  });

  it("finds SKU fragments, brand names and Polish words without diacritics", () => {
    expect(query("q=lozysko+skf+brg-6204").matches.map((p) => p.id)).toEqual([
      "6204",
    ]);
    expect(query("q=ŁOŻYSKO").matches).toHaveLength(4);
  });

  it("compares visible prices with inclusive decimal bounds", () => {
    expect(
      query("min=28,75&max=29.1&sort=-price").matches.map((p) => p.id),
    ).toEqual(["6204", "6205"]);
    expect(query("min=bad&max=Infinity").matches).toHaveLength(4);
    expect(query("max=0").matches).toHaveLength(0);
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
    const data = filterListing(
      [item],
      new URLSearchParams("min=10&sort=-price"),
      100,
    );
    expect(data.matches).toEqual([item]);
    expect(data.priceVisible).toBe(false);
    expect(data.prices).toEqual([]);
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
