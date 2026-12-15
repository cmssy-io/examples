import { shopActionPath } from "./locale-path";
import { describe, expect, it } from "vitest";
import {
  categoryPath,
  filterListing,
  listingQuery,
  listingPage,
  priceInput,
  toggle,
  type ListingProduct,
} from "./listing";
function part(
  id: string,
  brand: string,
  fromPrice: number,
  stock: number | null,
): ListingProduct {
  return {
    id,
    slug: id,
    title: "Łożysko " + id,
    sku: "BRG-" + id,
    brand: { id: "ref-" + brand, name: brand.toUpperCase(), slug: brand },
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
  it("combines selections within and across groups", () => {
    const data = query("brand=fag&brand=skf&stock=in&stock=low&sort=price");
    expect(data.matches.map((p) => p.id)).toEqual(["6205", "6204"]);
    expect(data.brands).toEqual(["fag", "skf"]);
    expect(data.stocks).toEqual(["in", "low"]);
  });

  it("pages only matching items and clamps a stale page number", () => {
    const data = query("brand=nsk");
    const result = listingPage(data.matches, "2", 2);
    expect(result).toEqual({ page: 1, pages: 1, pageItems: [parts[2]] });
    expect(listingPage(query("").matches, "2", 2).pageItems).toEqual(
      parts.slice(2),
    );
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

  it("maps old brand IDs to slugs and never searches by record ID", () => {
    expect(query("brand=ref-skf&brand=skf").brands).toEqual(["skf"]);
    expect(query("brand=ref-skf").matches.map((p) => p.brand?.name)).toEqual([
      "SKF",
      "SKF",
    ]);
    expect(query("q=ref-skf").matches).toHaveLength(0);
  });
  it("keeps products without a resolved brand in the catalog", () => {
    const data = filterListing(
      [{ ...parts[0]!, brand: null }],
      new URLSearchParams(),
      100,
    );
    expect(data.matches).toHaveLength(1);
    expect(data.brandCounts.size).toBe(0);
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
