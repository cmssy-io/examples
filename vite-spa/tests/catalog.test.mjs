import { test } from "node:test";
import assert from "node:assert/strict";
import { link, localizedPath, supported } from "../src/lib/links.ts";
import { compareProducts } from "../src/lib/product-sort.ts";
import { readRecordPages } from "../src/lib/record-pages.ts";

const site = { current: "en", default: "pl", enabled: ["pl", "en"] };
test("category and product links ignore tracking parameters and trailing slashes", () => {
  assert.equal(
    link("/c/bearings/?ref=test", site),
    "#catalog?category=bearings",
  );
  assert.equal(
    link("/en/p/part%202/?ref=test#section", site),
    "#catalog?product=part+2",
  );
});
test("CMS paths use the configured default language", () => {
  assert.equal(supported("/en/cart", site), false);
  assert.equal(link("/blog", site), "/en/blog");
  assert.equal(localizedPath("/en/blog", site, "pl"), "/blog");
  assert.equal(localizedPath("/", site, "pl"), "/");
  assert.equal(link("https://example.com", site), "https://example.com");
});
test("price sorting accepts shared and legacy keys", () => {
  const items = [
    { title: "Z", price: 99 },
    { title: "A", price: 1 },
  ];
  for (const key of ["price", "price_asc", "-price", "price_desc"]) {
    const first = [...items].sort(compareProducts("en", key))[0];
    assert.equal(first.price, ["price", "price_asc"].includes(key) ? 1 : 99);
  }
});
test("catalog pagination reads beyond 5000 rows", async () => {
  const items = Array.from({ length: 5001 }, (_, id) => ({ id: String(id) }));
  assert.deepEqual(
    await readRecordPages(async (offset) => ({
      items: items.slice(offset, offset + 50),
      hasMore: offset + 50 < items.length,
    })),
    items,
  );
});

test("restarts when a deletion shifts the next page without an overlap", async () => {
  let pass = 0;
  const result = await readRecordPages(async (offset) => {
    if (offset === 0) pass++;
    const ids = offset ? ["d"] : pass === 1 ? ["a", "b"] : ["b", "c"];
    return {
      items: ids.map((id) => ({ id })),
      hasMore: offset === 0,
      total: !offset && pass === 1 ? 4 : 3,
    };
  });
  assert.deepEqual(
    result.map((item) => item.id),
    ["b", "c", "d"],
  );
});

test("a CMS link seeds the catalog search with a decoded SKU", () => {
  assert.equal(link("/c/all?q=6205&ref=home", site), "#catalog?q=6205");
  assert.equal(
    link("/en/c/bearings/?q=SKF%206205#grid", site),
    "#catalog?category=bearings&q=SKF+6205",
  );
});
