import { categoryWithDescendants, leafCategories } from "../lib/category-tree";
import { listingProduct } from "../lib/listing";
import {
  loadCatalog,
  loadCategories,
  PAGE_SIZE,
  sortProducts,
} from "./catalog";

export async function loadListing(slug: string, locale: string) {
  const categories = await loadCategories(locale);
  const category =
    slug === "all" ? null : categories.find((item) => item.slug === slug);
  if (slug !== "all" && !category) return null;
  const branch =
    category && new Set(categoryWithDescendants(categories, category.id));
  const { items: products, brandsAvailable } = await loadCatalog(locale);
  const items = branch
    ? products.filter((p) => p.categoryId && branch.has(p.categoryId))
    : products;
  return {
    category: category ?? null,
    categorySlug: slug,
    pageSize: PAGE_SIZE,
    brandsAvailable,
    categories: leafCategories(categories).map(({ name, slug, image }) => ({
      name,
      slug,
      image,
    })),
    products: sortProducts(items, "title").map(listingProduct),
  };
}
