import { expect, it } from "vitest";
import { navigationCategories, categoryWithDescendants } from "./category-tree";

const categories = [
  { id: "drives", parentId: null },
  { id: "motors", parentId: "drives" },
  { id: "gearboxes", parentId: "motors" },
  { id: "tools", parentId: null },
];

it("shows leaf categories by default and respects pinned branches in CMS order", () => {
  expect(navigationCategories(categories, []).map((c) => c.id)).toEqual([
    "gearboxes",
    "tools",
  ]);
  expect(
    navigationCategories(categories, ["tools", "drives"]).map((c) => c.id),
  ).toEqual(["tools", "drives"]);
});
it("reads draft category ids and published relation records in menu order", () => {
  const selection = [{ category: "tools" }, { category: { id: "drives" } }];
  expect(navigationCategories(categories, selection).map((c) => c.id)).toEqual([
    "tools", "drives",
  ]);
});

it("includes descendants exactly once and excludes unrelated categories", () => {
  expect(categoryWithDescendants(categories, "drives")).toEqual([
    "drives",
    "motors",
    "gearboxes",
  ]);
});
