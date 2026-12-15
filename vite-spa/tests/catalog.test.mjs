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
