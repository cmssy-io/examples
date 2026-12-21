import { compareProducts } from "../lib/product-sort";
import { readRecordPages } from "../lib/record-pages";
import { ttlCache } from "../lib/ttl-cache";
import { mediaUrl, type CmssyModelRecord } from "@cmssy/core";
import {
  CATEGORY_MODEL,
  PRODUCT_MODEL,
  type CatalogModels,
} from "./catalog-models";
import { client } from "./gateway";

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  image: string | null;
  code: string | null;
  description: string | null;
  sortOrder: number | null;
}

export interface Product {
  id: string;
  title: string;
  slug: string;
  sku: string | null;
  price: number | null;
  image: string | null;
  description: string;
  brand: string | null;
  categoryId: string | null;
}

export interface Locales {
  current: string;
  default: string;
}

const categoryCache = ttlCache<Category[]>(60000);
export function loadCategories(locales: Locales): Promise<Category[]> {
  return categoryCache(locales.current, () => fetchCategories(locales));
}
async function fetchCategories(locales: Locales): Promise<Category[]> {
  const items = await readRecordPages((offset) =>
    client.records.list(CATEGORY_MODEL, {
      locale: locales.current,
      translations: "localized",
      sort: { sortOrder: "asc" },
      limit: 50,
      offset,
    }),
  );
  return items
    .map((item) => ({
      id: item.id,
      name: item.data.name ?? "",
      slug: item.data.slug || item.id,
      parentId: item.data.parent ?? null,
      image: mediaUrl(item.data.image) ?? null,
      code: item.data.code || null,
      description: item.data.description || null,
      sortOrder:
        typeof item.data.sortOrder === "number" ? item.data.sortOrder : null,
    }))
    .sort(
      (a, b) =>
        (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
        (b.sortOrder ?? Number.MAX_SAFE_INTEGER),
    );
}

// Titles are localized. The delivery API cannot sort those fields, so share
// cached rows across the hero, product grid and search.
const productRows =
  ttlCache<CmssyModelRecord<CatalogModels["product"]>[]>(60000);
const brandRows = ttlCache<CmssyModelRecord<CatalogModels["brand"]>[]>(60000);
type CatalogOptions = { categoryId?: string; sort?: string; limit?: number };

export async function loadCatalog(
  locales: Locales,
  options: CatalogOptions = {},
) {
  const items = await productRows(locales.current, () =>
    readRecordPages((offset) =>
      client.records.list(PRODUCT_MODEL, {
        translations: "localized",
        locale: locales.current,
        limit: 50,
        offset,
      }),
    ),
  );
  // A newer product list can reference brands missing from an older index.
  const ids = new Set(items.map((row) => row.data.brand).filter(Boolean));
  const key = JSON.stringify([locales.current, [...ids].sort()]);
  const rows = await brandRows(key, () => {
    const signal = AbortSignal.timeout(8_000);
    return readRecordPages((offset) =>
      client.records.list("brand", {
        translations: "localized",
        locale: locales.current,
        sort: { name: "asc" },
        limit: 50,
        offset,
        signal,
      }),
    );
  }).catch(() => null);
  const brands = new Map(rows?.map(({ id, data }) => [id, data.name]));
  const products: Product[] = items.map((item) => ({
    id: item.id,
    title: item.data.title ?? "",
    slug: item.data.slug || item.id,
    sku: item.data.sku || null,
    price: typeof item.data.price === "number" ? item.data.price : null,
    image: mediaUrl(item.data.image) ?? null,
    brand: brands.get(item.data.brand ?? "") || null,
    description: (item.data.description ?? "").replace(/<[^>]+>/g, " ").trim(),
    categoryId: item.data.category || null,
  }));
  const filtered = products.filter(
    (p) => !options.categoryId || p.categoryId === options.categoryId,
  );
  filtered.sort(compareProducts(locales.current, options.sort));
  return {
    items: filtered.slice(0, options.limit),
    brandsAvailable: rows !== null,
  };
}

export async function loadProducts(
  locales: Locales,
  options: CatalogOptions = {},
): Promise<Product[]> {
  const { items } = await loadCatalog(locales, {
    ...options,
    limit: options.limit ?? 8,
  });
  return items;
}
