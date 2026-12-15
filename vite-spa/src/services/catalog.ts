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
  const items: RecordRow[] = [];
  for (let page = 0; page < 100; page++) {
    const data = await client.queryScoped<{
      public: {
        model: {
          records: { items: RecordRow[]; hasMore: boolean } | null;
        } | null;
      } | null;
    }>(MODEL_RECORDS_QUERY, {
      modelSlug,
      locale: locales.current,
      ...extra,
      limit: 50,
      offset: items.length,
    });
    const batch = data?.public?.model?.records;
    if (!batch?.items.length) break;
    items.push(...batch.items);
    if (!batch.hasMore) break;
  }
  return items;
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

export async function loadCategories(locales: Locales): Promise<Category[]> {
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
// one scan of this demo catalog across the hero, product grid and search.
const scans = new Map<string, Promise<Product[]>>();
function catalog(locales: Locales) {
  const key = locales.current;
  const cached = scans.get(key);
  if (cached) return cached;
  const request = fetchProducts(locales).finally(() => scans.delete(key));
  scans.set(key, request);
  return request;
}

async function fetchProducts(locales: Locales): Promise<Product[]> {
  const [items, rows] = await Promise.all([
    records(PRODUCT_MODEL, locales),
    records("brand", locales, { sort: "name_asc" }),
  ]);
  const brands = new Map(
    rows.map(({ id, data }) => [id, text(data.name, locales)]),
  );
  return items.map((item) => ({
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
}

export async function loadProducts(
  locales: Locales,
  options: { categoryId?: string; sort?: string; limit?: number } = {},
): Promise<Product[]> {
  const all = await catalog(locales);
  const items = all.filter(
    (p) => !options.categoryId || p.categoryId === options.categoryId,
  );
  const collator = new Intl.Collator(locales.current, { numeric: true });
  items.sort((a, b) => {
    if (options.sort === "price_asc" || options.sort === "price_desc") {
      const delta = (a.price ?? 0) - (b.price ?? 0);
      if (delta) return options.sort === "price_asc" ? delta : -delta;
    }
    return collator.compare(a.title, b.title);
  });
  return items.slice(0, options.limit ?? 8);
}
