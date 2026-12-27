import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogProducts } from "../forma-store/lib/catalog.ts";
import {
  signupUrl,
  planPrice,
  completeRows,
} from "../pulse-saas/lib/content.ts";

const item = { record: "0123456789abcdef01234567", name: "Lamp", price: 12.34 };
test("prices and ids must be valid before rendering a product", () => {
  assert.equal(catalogProducts([item])[0].cents, 1234);
  for (const price of [
    0,
    -5,
    1.005,
    21474836.48,
    NaN,
    Infinity,
    undefined,
    null,
    "",
    1e20,
  ])
    assert.deepEqual(catalogProducts([{ ...item, price }]), [], String(price));
  for (const record of ["", "not-an-id", undefined])
    assert.deepEqual(catalogProducts([{ ...item, record }]), []);
  assert.deepEqual(
    catalogProducts([item, { ...item, record: item.record.toUpperCase() }]),
    [],
  );
  assert.deepEqual(catalogProducts([]), []);
});
test("signup accepts complete HTTPS URLs only", () => {
  for (const url of [
    "https://",
    "https:///",
    "http://example.org",
    "https://user:pass@example.org",
    "https://bad host",
    "javascript:alert(1)",
    "https://?",
  ])
    assert.equal(signupUrl(url), null, url);
  assert.equal(
    signupUrl("https://example.org/signup?ref=test"),
    "https://example.org/signup?ref=test",
  );
});
test("prices are cents-precise and the free tier is valid", () => {
  assert.equal(planPrice(0, 29), 0);
  assert.equal(planPrice(9.99, 29), 9.99);
  assert.equal(planPrice(undefined, 29), 29);
  for (const v of [-1, -4.567, Infinity, NaN, 0.001, 1e20])
    assert.equal(planPrice(v, 29), null, String(v));
});
test("empty lists stay empty, incomplete rows never render", () => {
  const valid = { question: "what", answer: "yes" };
  assert.deepEqual(
    completeRows(
      [{}, valid, { question: "", answer: "x" }],
      "question",
      "answer",
    ),
    [valid],
  );
  assert.deepEqual(completeRows([], "title", "detail"), []);
});
