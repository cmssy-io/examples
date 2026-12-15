import { compareProducts } from "../lib/product-sort";
import { readRecordPages } from "../lib/record-pages";
import { ttlCache } from "../lib/ttl-cache";
import { mediaUrl, type MediaLike } from "@cmssy/react";
import { pickLocalized } from "../lib/localized";
import { CATEGORY_MODEL, PRODUCT_MODEL } from "./catalog-models";
import { client, MODEL_RECORDS_QUERY } from "./gateway";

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

type RecordRow = { id: string; data: Record<string, unknown> };

async function records(
  modelSlug: string,
  locales: Locales,
  extra: Record<string, unknown> = {},
): Promise<RecordRow[]> {
  const signal = modelSlug === "brand" ? AbortSignal.timeout(8_000) : undefined;
  return readRecordPages<RecordRow>(async (offset) => {
    const data = await client.queryScoped<{
      public: {
        model: {
          records: {
            items: RecordRow[];
            hasMore: boolean;
            total: number;
          } | null;
        } | null;
      } | null;
    }>(
      MODEL_RECORDS_QUERY,
      {
        modelSlug,
        locale: locales.current,
        ...extra,
        limit: 50,
        offset,
      },
      { signal, retry: "interactive" },
    );
    return data?.public?.model?.records;
  });
}

export interface Locales {
  current: string;
  default: string;
}

function text(value: unknown, locales: Locales): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    return pickLocalized(value as never, locales.current, locales.default);
  }
  return "";
}

const categoryCache = ttlCache<Category[]>(60000);
export function loadCategories(locales: Locales): Promise<Category[]> {
  return categoryCache(locales.current, () => fetchCategories(locales));
}
async function fetchCategories(locales: Locales): Promise<Category[]> {
  const items = await records(CATEGORY_MODEL, locales, {
    sort: "sortOrder_asc",
  });
  return items
    .map((item) => ({
      id: item.id,
      name: text(item.data.name, locales),
      slug: String(item.data.slug || item.id),
      parentId: typeof item.data.parent === "string" ? item.data.parent : null,
      image: mediaUrl(item.data.image as MediaLike) ?? null,
      code: item.data.code ? String(item.data.code) : null,
      description: text(item.data.description, locales) || null,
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
const productRows = ttlCache<RecordRow[]>(60000);
const brandRows = ttlCache<RecordRow[]>(60000);
type CatalogOptions = { categoryId?: string; sort?: string; limit?: number };

export async function loadCatalog(
  locales: Locales,
  options: CatalogOptions = {},
) {
  const items = await productRows(locales.current, () =>
    records(PRODUCT_MODEL, locales),
  );
  // A newer product list can reference brands missing from an older index.
  const ids = new Set(items.map((row) => row.data.brand).filter(Boolean));
  const key = JSON.stringify([locales.current, [...ids].sort()]);
  const rows = await brandRows(key, () =>
    records("brand", locales, { sort: "name_asc" }),
  ).catch(() => null);
  const brands = new Map(
    rows?.map(({ id, data }) => [id, text(data.name, locales)]),
  );
  const products: Product[] = items.map((item) => ({
    id: item.id,
    title: text(item.data.title, locales),
    slug: String(item.data.slug || item.id),
    sku: item.data.sku ? String(item.data.sku) : null,
    price: typeof item.data.price === "number" ? item.data.price : null,
    image: mediaUrl(item.data.image as MediaLike) ?? null,
    brand: brands.get(String(item.data.brand)) || null,
    description: text(item.data.description, locales)
      .replace(/<[^>]+>/g, " ")
      .trim(),
    categoryId: item.data.category ? String(item.data.category) : null,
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
