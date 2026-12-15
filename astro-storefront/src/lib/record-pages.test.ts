import { expect, it } from "vitest";
import { readRecordPages } from "./record-pages";

it("scans past 100 pages and advances by the returned length", async () => {
  const rows = Array.from({ length: 5001 }, (_, id) => ({ id: String(id) }));
  const items = await readRecordPages(async (offset) => {
    const page = rows.slice(offset, offset + (offset === 0 ? 37 : 50));
    return { items: page, hasMore: offset + page.length < rows.length };
  });
  expect(items).toEqual(rows);
});
it("stops a stalled scan instead of returning a partial catalog", async () => {
  await expect(
    readRecordPages(async () => ({ items: [{ id: "first" }], hasMore: true })),
  ).rejects.toThrow("Missing or repeated catalog page");
});

it("restarts once when pages overlap after a concurrent insert", async () => {
  let pass = 0;
  const result = await readRecordPages(async (offset) => {
    if (offset === 0) pass++;
    const ids = offset ? ["b", "c"] : pass === 1 ? ["a", "b"] : ["new", "a"];
    return { items: ids.map((id) => ({ id })), hasMore: offset === 0 };
  });
  expect(result.map((item) => item.id)).toEqual(["new", "a", "b", "c"]);
});

it("restarts when a deletion shifts the next page without an overlap", async () => {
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
  expect(result.map((item) => item.id)).toEqual(["b", "c", "d"]);
});
