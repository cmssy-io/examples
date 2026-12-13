import { describe, expect, it } from "vitest";
import {
  MAX_CATEGORY_DEPTH,
  categorySlugChain,
  categoryWithDescendants,
  leafCategories,
  productPath,
  type CategoryNode,
} from "./category-tree";

function node(id: string, parentId: string | null = null): CategoryNode {
  return { id, slug: `${id}-slug`, parentId };
}

const TREE = [
  node("parts"),
  node("drives", "parts"),
  node("bearings", "drives"),
  node("seals", "drives"),
  node("tools"),
];

describe("a category's slug chain", () => {
  it("is the category alone while no category has a parent", () => {
    expect(categorySlugChain([node("bearings"), node("tools")], "bearings")).toEqual(
      ["bearings-slug"],
    );
  });

  it("runs from the root down to the category", () => {
    expect(categorySlugChain(TREE, "bearings")).toEqual([
      "parts-slug",
      "drives-slug",
      "bearings-slug",
    ]);
  });

  it("is empty for no category and for one the list does not hold", () => {
    expect(categorySlugChain(TREE, null)).toEqual([]);
    expect(categorySlugChain(TREE, "gone")).toEqual([]);
  });

  it("falls back to the category alone when a parent is missing", () => {
    const broken = [node("drives", "unpublished"), node("bearings", "drives")];

    expect(categorySlugChain(broken, "bearings")).toEqual(["bearings-slug"]);
  });

  it("falls back to the category alone when the chain loops", () => {
    const loop = [node("a", "c"), node("b", "a"), node("c", "b")];

    expect(categorySlugChain(loop, "c")).toEqual(["c-slug"]);
    expect(categorySlugChain([node("self", "self")], "self")).toEqual([
      "self-slug",
    ]);
  });

  it("holds a chain of ten categories and gives up on the eleventh", () => {
    const deep = (length: number) =>
      Array.from({ length }, (_, index) =>
        node(`c${index}`, index === 0 ? null : `c${index - 1}`),
      );

    const ten = deep(MAX_CATEGORY_DEPTH);
    expect(categorySlugChain(ten, "c9")).toEqual(
      ten.map((category) => category.slug),
    );
    expect(categorySlugChain(deep(MAX_CATEGORY_DEPTH + 1), "c10")).toEqual([
      "c10-slug",
    ]);
  });
});

describe("a product's address", () => {
  it("puts the category chain between /catalog and the product's slug", () => {
    expect(productPath({ slug: "skf-6204", categoryId: "bearings" }, TREE)).toBe(
      "/catalog/parts-slug/drives-slug/bearings-slug/skf-6204",
    );
  });

  it("is /catalog/<slug> for a product without a category", () => {
    expect(productPath({ slug: "skf-6204", categoryId: null }, TREE)).toBe(
      "/catalog/skf-6204",
    );
  });

  it("encodes each segment and keeps the slashes between them", () => {
    const categories = [{ id: "a", slug: "łożyska & co", parentId: null }];

    expect(productPath({ slug: "6204/2rs", categoryId: "a" }, categories)).toBe(
      "/catalog/%C5%82o%C5%BCyska%20%26%20co/6204%2F2rs",
    );
  });
});

describe("the categories a tree shows and lists", () => {
  it("shows every category while none has a parent", () => {
    const flat = [node("bearings"), node("tools")];

    expect(leafCategories(flat)).toEqual(flat);
  });

  it("shows only the categories nothing sits below, in their order", () => {
    expect(leafCategories(TREE).map((category) => category.id)).toEqual([
      "bearings",
      "seals",
      "tools",
    ]);
  });

  it("does not hide a category that names itself as parent", () => {
    expect(leafCategories([node("self", "self")])).toHaveLength(1);
  });

  it("lists a category with everything below it, and a leaf alone", () => {
    expect(categoryWithDescendants(TREE, "parts")).toEqual([
      "parts",
      "drives",
      "bearings",
      "seals",
    ]);
    expect(categoryWithDescendants(TREE, "tools")).toEqual(["tools"]);
  });

  it("ends on a loop", () => {
    const loop = [node("a", "b"), node("b", "a")];

    expect(categoryWithDescendants(loop, "a")).toEqual(["a", "b"]);
  });
});
