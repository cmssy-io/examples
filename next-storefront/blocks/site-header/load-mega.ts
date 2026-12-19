import { cache } from "react";
import { loadProducts, type BrandRef, type Product } from "@/lib/catalog";
import { loadCategories } from "@/lib/catalog-cached";
import { categoryChain, leafCategories } from "@/lib/category-tree";
import { previewSecret } from "@/lib/cmssy/preview-secret";
import { ttlCache } from "@/lib/ttl-cache";

export interface MegaCategory {
  isLeaf: boolean;
  id: string;
  name: string;
  slug: string;
  code: string;
  count: number;
  image: string | null;
  lines: Array<{ slug: string; path: string; title: string }>;
  brands: BrandRef[];
  featured: { path: string; title: string } | null;
}

const LINES_PER_CATEGORY = 8;
const MAX_BRANDS = 5;
const cachedMenu = ttlCache<MegaCategory[]>(60_000);

async function buildMegaMenu(locale?: string): Promise<MegaCategory[]> {
  const [categories, products] = await Promise.all([
    loadCategories(locale),
    loadProducts({ locale, limit: "all" }),
  ]);

  const byCategory = new Map<string, Product[]>();
  for (const product of products.items) {
    if (!product.categoryId) continue;
    for (const category of categoryChain(categories, product.categoryId)) {
      const list = byCategory.get(category.id) ?? [];
      list.push(product);
      byCategory.set(category.id, list);
    }
  }

  const leaves = new Set(leafCategories(categories));
  return categories
    .filter((category) => byCategory.has(category.id))
    .map((category) => {
      const all = byCategory.get(category.id) ?? [];
      const items = all.slice(0, LINES_PER_CATEGORY);

      const brands: BrandRef[] = [];
      for (const product of items) {
        const brand = product.brand;
        if (brand && !brands.some((known) => known.id === brand.id)) {
          brands.push(brand);
        }
      }

      return {
        isLeaf: leaves.has(category),
        id: category.id,
        name: category.name,
        slug: category.slug,
        code: category.code ?? category.slug.slice(0, 3).toUpperCase(),
        count: all.length,
        image: items[0]?.image ?? items[0]?.gallery[0] ?? null,
        lines: items.map((product) => ({
          slug: product.slug,
          path: product.path,
          title: product.title,
        })),
        brands: brands.slice(0, MAX_BRANDS),
        featured: items[0]
          ? { path: items[0].path, title: items[0].title }
          : null,
      };
    });
}

export const loadNavigationCategories = cache(
  async (locale?: string): Promise<MegaCategory[]> => {
    // Drafts can supply the only product in a category. Keep them request-local.
    const menu = (await previewSecret())
      ? buildMegaMenu(locale)
      : cachedMenu(locale ?? "", () => buildMegaMenu(locale));
    // A failed optional menu should neither block the listing nor cache an empty menu.
    return menu.catch((error: unknown) => {
      console.error("header: menu scan failed", error);
      return [];
    });
  },
);


// The grid, hero and catalog use only stocked leaves.
export async function loadMegaMenu(locale?: string) {
  return (await loadNavigationCategories(locale)).filter((item) => item.isLeaf);
}
