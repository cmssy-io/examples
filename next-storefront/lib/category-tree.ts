export const MAX_CATEGORY_DEPTH = 10;

export type CategoryNode = {
  id: string;
  slug: string;
  parentId: string | null;
};

/**
 * A category and its ancestors, root first. A chain that loops, names a parent
 * that is not in the list or runs past `MAX_CATEGORY_DEPTH` is not a tree to
 * build an address from, so it answers with the category alone.
 */
export function categoryChain<T extends CategoryNode>(
  categories: readonly T[],
  categoryId: string | null | undefined,
): T[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const own = categoryId ? byId.get(categoryId) : undefined;
  if (!own) return [];

  const chain = [own];
  let parentId = own.parentId;
  while (parentId) {
    const parent = byId.get(parentId);
    if (!parent || chain.length >= MAX_CATEGORY_DEPTH) {
      return [own];
    }
    chain.unshift(parent);
    parentId = parent.parentId;
  }
  return chain;
}

export function categorySlugChain(
  categories: readonly CategoryNode[],
  categoryId: string | null | undefined,
): string[] {
  return categoryChain(categories, categoryId).map((category) => category.slug);
}

/**
 * The product's address, the one the workspace's `urlPattern`
 * `/{locale?}/catalog/{category.parent*.slug}/{slug}` builds, without the locale.
 */
export function productPath(
  product: { slug: string; categoryId: string | null },
  categories: readonly CategoryNode[],
): string {
  const segments = [
    ...categorySlugChain(categories, product.categoryId),
    product.slug,
  ];
  return `/catalog/${segments.map(encodeURIComponent).join("/")}`;
}

/** The categories no other category names as its parent. */
export function leafCategories<T extends CategoryNode>(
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
  categories: readonly CategoryNode[],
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
