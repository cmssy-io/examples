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

it("confirms the latest rows after an insert overlaps pages", async () => {
  let pass = 0;
  const result = await readRecordPages(async (offset) => {
    if (offset === 0) pass++;
    const ids = offset ? ["b", "c"] : pass === 1 ? ["a", "b"] : ["new", "a"];
    return { items: ids.map((id) => ({ id, pass })), hasMore: offset === 0 };
  });
  expect(pass).toBe(3);
  expect(result.every((item) => item.pass === 3)).toBe(true);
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

it("checks IDs when a deletion and insertion keep the same total", async () => {
  const before = Array.from({ length: 52 }, (_, i) => ({ id: String(i + 1) }));
  const after = [...before.slice(1), { id: "53" }];
  let rows = before;
  const result = await readRecordPages(async (offset) => {
    const items = rows.slice(offset, offset + 50);
    rows = after;
    return {
      items,
      total: rows.length,
      hasMore: offset + items.length < rows.length,
    };
  });
  expect(result).toEqual(after);
});

it("rejects repeated changes instead of caching an inconsistent catalog", async () => {
  let pass = 0;
  const scan = readRecordPages(async (offset) => {
    if (!offset) pass++;
    return {
      items: [{ id: offset ? "tail" : String(pass) }],
      hasMore: !offset,
      total: 2,
    };
  });
  await expect(scan).rejects.toThrow("Missing or repeated catalog page");
  expect(pass).toBe(3);
});

it("does not re-read a single page", async () => {
  let calls = 0;
  await readRecordPages(async () => {
    calls++;
    return { items: [{ id: "only" }], hasMore: false, total: 1 };
  });
  expect(calls).toBe(1);
});
