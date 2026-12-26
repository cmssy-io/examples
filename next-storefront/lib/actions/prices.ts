"use server";

import { loadCategories } from "@/lib/catalog-cached";
import { categoryWithDescendants } from "@/lib/category-tree";
import { listingProduct, MAX_CATALOG_VALUES } from "@/lib/listing";
import { loadPricedProducts } from "@/services/prices";
import { resolveSiteLocales } from "@/services/site";

export async function productGridAction(
  categoryId: string | undefined,
  sort: string,
  limit: number,
  locale?: string,
) {
  try {
    const { items, nextChangeAt, serverTime } = await loadPricedProducts({
      categoryId,
      sort,
      limit,
      locale,
    });
    return { items: items.map(listingProduct), nextChangeAt, serverTime };
  } catch (error) {
    console.error(error);
    return { items: [], nextChangeAt: null, serverTime: 0 };
  }
}

export async function menuPreviewAction(id: string, locale: string) {
  try {
    if (!(await resolveSiteLocales()).locales.includes(locale)) return null;
    const categories = await loadCategories(locale);
    if (!categories.some((category) => category.id === id)) return null;
    const categoryIds = categoryWithDescendants(categories, id);
    if (categoryIds.length > MAX_CATALOG_VALUES) return null;
    const { items, total } = await loadPricedProducts({
      categoryIds,
      locale,
      limit: 8,
    });
    const brands = new Map(
      items.flatMap(({ brand }) => (brand ? [[brand.id, brand] as const] : [])),
    );
    return {
      id,
      locale,
      count: total,
      lines: items.map(({ slug, title, path }) => ({ slug, title, path })),
      brands: [...brands.values()].slice(0, 5),
      image: items[0]?.image ?? items[0]?.gallery[0] ?? null,
    };
  } catch (error) {
    console.error(error);
    return null;
  }
}
