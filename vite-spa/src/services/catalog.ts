import { catalogSort } from "../lib/product-sort";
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

const brandRows = ttlCache<CmssyModelRecord<CatalogModels["brand"]>[]>(60000);
type CatalogOptions = {
  categoryId?: string;
  categoryIds?: string[];
  sort?: string;
  limit?: number;
  offset?: number;
  search?: string;
  slug?: string;
  signal?: AbortSignal;
};

export async function loadCatalog(
  locales: Locales,
  options: CatalogOptions = {},
) {
  const rows = await brandRows(locales.current, () => {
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
  const categoryIds =
    options.categoryIds ??
    (options.categoryId ? [options.categoryId] : undefined);
  if (categoryIds && categoryIds.length > 250) {
    return {
      items: [] as Product[],
      brandsAvailable: true,
      total: 0,
      hasMore: false,
      chooseCategory: true,
    };
  }
  const search = options.search?.trim().slice(0, 256);
  const brandsAvailable = rows !== null && brands.size <= 250;
  const page = await client.commerce.products.catalog({
    modelSlug: PRODUCT_MODEL,
    locale: locales.current,
    limit: options.slug
      ? 1
      : Math.max(1, Math.min(50, Math.trunc(options.limit ?? 20))),
    offset: options.offset ?? 0,
    search,
    filter: options.slug ? { slug: options.slug } : undefined,
    sort: catalogSort(options.sort),
    scope: categoryIds ? { field: "category", values: categoryIds } : undefined,
    facet:
      search && brandsAvailable
        ? {
            field: "brand",
            labels: Object.fromEntries(
              [...brands].map(([id, name]) => [id, name?.slice(0, 256) ?? ""]),
            ),
          }
        : undefined,
    signal: options.signal,
  });
  const records = page.items.map(({ record }) => ({
    id: record.id,
    data: record.data,
  }));
  // A product without a stored slug uses its ID in links.
  if (!records.length && options.slug && /^[a-f0-9]{24}$/i.test(options.slug)) {
    const item = await client.records.get(PRODUCT_MODEL, options.slug, {
      locale: locales.current,
      translations: "localized",
      signal: options.signal,
    });
    if (item && !item.data.slug) records.push(item);
  }
  const products: Product[] = records.map((item) => ({
    id: item.id,
    title: item.data.title ?? "",
    slug: item.data.slug || item.id,
    sku: item.data.sku || null,
    image: mediaUrl(item.data.image) ?? null,
    brand: brands.get(item.data.brand ?? "") || null,
    description: (item.data.description ?? "").replace(/<[^>]+>/g, " ").trim(),
    categoryId: item.data.category || null,
  }));
  return {
    items: products,
    brandsAvailable,
    chooseCategory: false,
    total: options.slug ? products.length : page.total,
    hasMore: page.hasMore,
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
