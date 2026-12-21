import { cache } from "react";
import { loadCategories } from "@/lib/catalog-cached";
import { leafCategories } from "@/lib/category-tree";

// Keep the shared header independent of any buyer's catalogue.
export const loadNavigationCategories = cache(async (locale?: string) => {
  try {
    const categories = await loadCategories(locale);
    const leaves = new Set(leafCategories(categories));
    return categories.map((category) => ({
      isLeaf: leaves.has(category),
      id: category.id,
      name: category.name,
      slug: category.slug,
      code: category.code ?? category.slug.slice(0, 3).toUpperCase(),
      image: category.image ?? null,
    }));
  } catch (error) {
    console.error("header: menu read failed", error);
    return [];
  }
});

export type MegaCategory = Awaited<
  ReturnType<typeof loadNavigationCategories>
>[number];

export async function loadMegaMenu(locale?: string) {
  return (await loadNavigationCategories(locale)).filter((item) => item.isLeaf);
}
