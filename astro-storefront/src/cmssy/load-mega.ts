import { leafCategories } from "../lib/category-tree";
import { ttlCache } from "../lib/ttl-cache";
import {
  loadAllProducts,
  loadCategories,
  sortProducts,
  type Product,
  type Brand,
} from "../services/catalog";

export interface MegaCategory {
  id: string;
  name: string;
  slug: string;
  code: string;
  image: string | null;
  count: number;
  lines: Array<{ slug: string; title: string }>;
  brands: Brand[];
  featured: { slug: string; title: string } | null;
}

const LINES_PER_CATEGORY = 8;
const MAX_BRANDS = 5;
const cachedMenu = ttlCache<MegaCategory[]>(60_000);

async function buildMegaMenu(locale?: string): Promise<MegaCategory[]> {
  const [categories, products] = await Promise.all([
    loadCategories(locale),
    loadAllProducts(locale),
  ]);

  const byCategory = new Map<string, Product[]>();
  for (const product of sortProducts(products, "title")) {
    if (!product.categoryId) continue;
    const list = byCategory.get(product.categoryId) ?? [];
    list.push(product);
    byCategory.set(product.categoryId, list);
  }

  return leafCategories(categories).map((category) => {
    const all = byCategory.get(category.id) ?? [];
    const items = all.slice(0, LINES_PER_CATEGORY);

    const brands: Brand[] = [];
    for (const product of items) {
      if (
        product.brand &&
        !brands.some((brand) => brand.id === product.brand?.id)
      ) {
        brands.push(product.brand);
      }
    }

    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      code: category.code ?? category.slug.slice(0, 3).toUpperCase(),
      image: category.image ?? items[0]?.image ?? null,
      count: all.length,
      lines: items.map((product) => ({
        slug: product.slug,
        title: product.title,
      })),
      brands: brands.slice(0, MAX_BRANDS),
      featured: items[0]
        ? { slug: items[0].slug, title: items[0].title }
        : null,
    };
  });
}

export function loadMegaMenu(locale?: string): Promise<MegaCategory[]> {
  return cachedMenu(locale ?? "", () => buildMegaMenu(locale));
}
