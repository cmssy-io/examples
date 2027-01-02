import { expect, it, vi } from "vitest";
import { collectProductIds } from "./product-snapshot.mjs";

type Page = {
  items: { id: string; data: { sku: string } }[];
  total: number;
  hasMore: boolean;
  nextCursor: string | null;
};

const A = "0123456789abcdef01234567";
const B = "ffffffffffffffffffffffff";
const C = "999999999999999999999999";
const D = "a0a0a0a0a0a0a0a0a0a0a0a0";
const REPEATED = "Invalid or repeated product in sitemap";
const DRIFTED = "Catalogue changed during sitemap generation";
const UNFINISHED = "Missing sitemap continuation";

const page = (
  ids: string[],
  total: number,
  nextCursor: string | null = null,
  hasMore = nextCursor !== null,
): Page => ({
  items: ids.map((id) => ({ id, data: { sku: id || "test" } })),
  total,
  hasMore,
  nextCursor,
});

const reader = (pages: Record<string, Page>) =>
  vi.fn(async (after: string | null) => pages[after ?? "start"]);

it("follows each cursor and returns every id in page order", async () => {
  const read = reader({
    start: page([A, B], 4, "c1"),
    c1: page([C], 4, "c2"),
    c2: page([D], 4),
  });
  expect(await collectProductIds(read)).toEqual([A, B, C, D]);
  expect(read.mock.calls).toEqual([[null], ["c1"], ["c2"]]);
});

it("returns nothing for an empty catalogue after a single read", async () => {
  const read = reader({ start: page([], 0) });
  expect(await collectProductIds(read)).toEqual([]);
  expect(read.mock.calls).toEqual([[null]]);
});

it.each<[string, Record<string, Page>, string]>([
  [
    "an id repeated on a later page",
    { start: page([A, B], 3, "c1"), c1: page([A], 3) },
    REPEATED,
  ],
  ["more ids than the total", { start: page([A, B], 1) }, REPEATED],
  [
    "a total that drifts between pages",
    { start: page([A], 2, "c1"), c1: page([B], 3) },
    DRIFTED,
  ],
  ["a fractional total", { start: page([A], 1.5) }, DRIFTED],
  [
    "a final page short of the total",
    { start: page([A, B], 3) },
    "Incomplete catalogue sitemap",
  ],
  [
    "more promised without a cursor",
    { start: page([A], 2, null, true) },
    UNFINISHED,
  ],
  [
    "an empty page that promises more",
    { start: page([], 1, "c1") },
    UNFINISHED,
  ],
  [
    "more promised after the total is reached",
    { start: page([A], 1, "c1") },
    UNFINISHED,
  ],
])("refuses %s", async (_case, pages, message) => {
  await expect(collectProductIds(reader(pages))).rejects.toThrow(
    new Error(message),
  );
});

it.each([
  ["uppercase hex", "0123456789ABCDEF01234567"],
  ["a trailing character", `${A}0`],
  ["a leading character", `x${A}`],
  ["23 characters", A.slice(1)],
  ["a letter past f", "gggggggggggggggggggggggg"],
  ["an empty string", ""],
])("refuses an id with %s", async (_case, id) => {
  await expect(
    collectProductIds(reader({ start: page([id], 1) })),
  ).rejects.toThrow(new Error(REPEATED));
});
