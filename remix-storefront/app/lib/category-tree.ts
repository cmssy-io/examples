import type { Category } from "../services/catalog";

/** The categories no other category names as its parent. */
export function leafCategories<T extends Pick<Category, "id" | "parentId">>(
  categories: readonly T[],
): T[] {
  const parents = new Set(
    categories.flatMap((category) =>
      category.parentId && category.parentId !== category.id
        ? [category.parentId]
        : [],
    ),
  );
  return categories.filter((category) => !parents.has(category.id));
}

/** The category's id, then the id of every category below it. */
export function categoryWithDescendants(
  categories: readonly Pick<Category, "id" | "parentId">[],
  categoryId: string,
): string[] {
  const ids = [categoryId];
  const seen = new Set(ids);
  for (let index = 0; index < ids.length; index += 1) {
    for (const category of categories) {
      if (category.parentId === ids[index] && !seen.has(category.id)) {
        seen.add(category.id);
        ids.push(category.id);
      }
    }
  }
  return ids;
}

/** The editor can pin entire branches, in a specific order. */
export function navigationCategories<
  T extends Pick<Category, "id" | "parentId">,
>(categories: readonly T[], ids: readonly string[]) {
  if (!ids.length) return leafCategories(categories);
  const byId = new Map(categories.map((item) => [item.id, item]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}
