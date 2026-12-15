import type { Product } from "../services/catalog";

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ł/g, "l")
    .replace(/[-_\s/]+/g, " ");

export function searchCatalog(
  items: Product[],
  categoryIds: Set<string> | null,
  search: string,
  brandsAvailable: boolean,
) {
  const terms = normalize(search.trim()).split(" ").filter(Boolean);
  const matches = items.filter((item) => {
    if (categoryIds && (!item.categoryId || !categoryIds.has(item.categoryId)))
      return false;
    const name = normalize([item.title, item.brand, item.sku].join(" "));
    return terms.every((t) => name.includes(t));
  });
  return { matches, partial: !brandsAvailable && terms.length > 0 };
}
