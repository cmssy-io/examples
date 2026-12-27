import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contactEmail,
  projectRows,
  coverDescription,
} from "../folio-agency/lib/content.ts";
import {
  catalogProducts,
  photoDescription,
} from "../forma-store/lib/catalog.ts";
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

test("Folio keeps a single valid mailbox without injecting recipients or replacing it with demo data", () => {
  assert.equal(
    contactEmail(" studio+jobs@example.org "),
    "studio+jobs@example.org",
  );
  for (const bad of [
    undefined,
    "",
    "x@",
    "a@b",
    "a,b@example.org",
    "a@example.org?cc=x",
    "a@b..com",
    "a%0Ab@example.org",
    "..a@example.org",
    "a@-x.org",
  ])
    assert.equal(contactEmail(bad), undefined, String(bad));
});
test("Folio honors a cleared list and keeps only named projects in the editor order", () => {
  assert.deepEqual(projectRows([]), []);
  assert.deepEqual(
    projectRows([
      {},
      { title: "  " },
      { title: " B ", category: " " },
      { title: "A", category: " All " },
    ]),
    [
      { title: "B", category: "Design" },
      { title: "A", category: "All" },
    ],
  );
});
test("Folio handles malformed rows and caps imported galleries at the editor limit", () => {
  assert.equal(contactEmail(123), undefined);
  assert.deepEqual(
    projectRows([null, { title: 1 }, { title: "OK", category: 42 }]),
    [{ title: "OK", category: "Design" }],
  );
  const rows = Array.from({ length: 17 }, (_, i) => ({
    title: String(i),
    category: "Art",
  }));
  assert.deepEqual(projectRows(rows), rows.slice(0, 16));
});

test("Folio preserves decorative covers and honors per-use image descriptions", () => {
  assert.equal(coverDescription("", "Override", "File"), "");
  assert.equal(coverDescription("Local", "Override", "File"), "Local");
  assert.equal(coverDescription(undefined, "Override", "File"), "Override");
  assert.equal(coverDescription(undefined, "  ", "File"), "File");
  assert.equal(coverDescription(undefined, undefined, undefined), undefined);
});

test("Forma respects local alt and decorative images before studio and asset descriptions", () => {
  const asset = { alt: "Library" };
  assert.equal(photoDescription({ ...asset, altText: "" }, "Studio"), "");
  assert.equal(
    photoDescription({ ...asset, altText: "Local" }, "Studio"),
    "Local",
  );
  assert.equal(photoDescription(asset, " Studio "), "Studio");
  assert.equal(photoDescription(asset, "  "), "Library");
  assert.equal(photoDescription(asset), "Library");
  assert.equal(photoDescription(undefined), undefined);
});
