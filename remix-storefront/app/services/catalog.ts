import { listingProduct } from "../lib/listing";
import { catalogueMinorUnits } from "../lib/money";
import { readRecordPages } from "../lib/record-pages";
import {
  mediaAlt,
  mediaUrl,
  mediaUrls,
  type CmssyProductList,
} from "@cmssy/core";
import { client } from "./gateway";
import {
  CartProductNamesDocument,
  ProductDocument,
  ProductVariantPageDocument,
} from "../graphql/generated/graphql";
// Generated from the workspace's models by `pnpm types`.
import type {
  CmssyRecordOf,
  Models,
  CmssyLocalized,
  CmssyMedia,
  ProductData,
} from "../graphql/models";
import { localizedText } from "../lib/localized";
import { ttlCache } from "../lib/ttl-cache";
import {
  fetchProductRoles,
  fetchShopSettings,
  type ProductRoles,
  type ShopSettings,
  type SiteTaxRates,
} from "./site";

export { PRODUCT_MODEL, CATEGORY_MODEL } from "./catalog-models";
import { PRODUCT_MODEL, CATEGORY_MODEL } from "./catalog-models";
import { retryMode } from "../lib/cmssy/retry-mode";
import { readAllVariants, variantStates } from "../lib/variants";
export const PAGE_SIZE = 20;
const API_PAGE_SIZE = 50;
const SCAN_TTL_MS = 60_000;

export type Category = {
  id: string;
  name: string;
  slug: string;
  image: string | null;
  parentId: string | null;
  code: string | null;
  description: string | null;
  sortOrder: number | null;
};

/** The `specs` object as the `product` model declares it, translatable fields resolved. */
export type ProductSpecs = {
  material?: string;
  dimensions?: string;
  weightKg?: number;
  standard?: string;
  operatingTemp?: string;
};

export type PriceTier = { minQty: number; price: number };

export type ProductMedia = { url: string; alt: string | null };

export type VariantOption = { name: string; value: string };

export type ProductVariant = {
  id: string;
  sku: string | null;
  price: number;
  inventory: number | null;
  selectedOptions: VariantOption[];
  tiers: PriceTier[];
};

export type Brand = { id: string; slug: string; name: string };

export type Product = {
  id: string;
  title: string;
  slug: string;
  sku: string;
  brand: Brand | null;
  categoryId: string | null;
  description: string | null;
  price: number;
  taxRate: number | null;
  unit: string | null;
  packaging: string | null;
  available: number | null;
  lowStockThreshold: number | null;
  specs: ProductSpecs | null;
  datasheetUrl: string | null;
  tiers: PriceTier[];
  image: string | null;
  gallery: string[];
  documents: ProductMedia[];
  video: ProductMedia | null;
  fromPrice: number;
  hasVariants: boolean;
  variantCount: number;
  variants: ProductVariant[];
};

/**
 * These queries carry a locale, so the field usually arrives resolved - but the
 * delivery API answers with the whole map whenever it does not, and a record
 * missing this language falls back to whichever one it has.
 */
function text(value: CmssyLocalized | undefined, fallback = ""): string {
  return localizedText(value, { fallback });
}

export async function localizedProductNames(
  locale: string,
  ids: string[],
): Promise<Record<string, string>> {
  const names: Record<string, string> = {};
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += API_PAGE_SIZE) {
    const result = await client.graphql.query(
      CartProductNamesDocument,
      { ids: unique.slice(i, i + API_PAGE_SIZE), locale },
      { retry: retryMode() },
    );
    for (const { id, data } of result.public.model.recordsByIds) {
      const value = (data as ProductData).title;
      const title = text(typeof value === "string" ? value : value?.[locale]);
      if (title) names[id] = title;
    }
  }
  return names;
}

function blank(value: string | null | undefined): string | null {
  return value?.trim() ? value : null;
}

function toMedia(media: CmssyMedia | null | undefined): ProductMedia | null {
  const url = mediaUrl(media);
  return url ? { url, alt: blank(mediaAlt(media)) } : null;
}

function byMinQty(a: PriceTier, b: PriceTier): number {
  return a.minQty - b.minQty;
}

function toVariant(variant: ProductVariant): ProductVariant {
  return {
    id: variant.id,
    sku: blank(variant.sku),
    price: variant.price,
    inventory: variant.inventory ?? null,
    selectedOptions: variant.selectedOptions.map(({ name, value }) => ({
      name,
      value,
    })),
    tiers: [...variant.tiers].sort(byMinQty),
  };
}

type CategoryRecord = CmssyRecordOf<Models["category"]["data"]>;

function toCategory(row: CategoryRecord): Category {
  const { data } = row;
  return {
    id: row.id,
    name: data.name?.trim() || "Unnamed",
    slug: data.slug || row.id,
    image: mediaUrl(data.image),
    parentId: blank(data.parent),
    code: blank(data.code),
    description: data.description?.trim() || null,
    sortOrder: data.sortOrder ?? null,
  };
}

const categoryRows = ttlCache<CategoryRecord[]>(SCAN_TTL_MS);
export async function loadCategories(locale?: string): Promise<Category[]> {
  const items = await categoryRows(locale ?? "", () =>
    readRecordPages((offset) =>
      client.records.list(CATEGORY_MODEL, {
        translations: "localized",
        sort: { sortOrder: "asc" },
        locale,
        offset,
        limit: API_PAGE_SIZE,
        retry: retryMode(),
      }),
    ),
  );
  return items.map(toCategory).sort((a, b) => {
    const left = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const right = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
    return left - right;
  });
}

export function resolveTaxRate(
  value: unknown,
  tax: SiteTaxRates | null,
): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") return tax?.rates.get(value) ?? null;
  if (value == null && tax?.defaultTaxRateId) {
    return tax.rates.get(tax.defaultTaxRateId) ?? null;
  }
  return null;
}

type ProductRecord = {
  id: string;
  data: ProductData;
  priceTiers?: PriceTier[];
  variantCount: number;
  variantPriceRange: { min: number } | null;
  available: number | null;
  variants?: ProductVariant[];
};

// Lists and details share one index per locale. A newly published product
// can reference a brand the previous scan did not know about.
const brandCache = ttlCache<{
  index: Map<string, Brand>;
  checked: Set<string>;
}>(SCAN_TTL_MS);
export async function loadBrandIndex(
  locale: string | undefined,
  products: ProductRecord[],
  facetIds: string[] = [],
) {
  const key = locale ?? "";
  const ids = new Set(facetIds);
  for (const row of products) {
    const id = row.data.brand;
    if (id) ids.add(id);
  }
  async function build() {
    const index = new Map<string, Brand>();
    const retry = retryMode();
    // Bound optional brand enrichment across every page and retry.
    const signal = AbortSignal.timeout(retry === "build" ? 210_000 : 8_000);
    const rows = await readRecordPages((offset) =>
      client.records.list("brand", {
        translations: "localized",
        sort: { name: "asc" },
        locale,
        offset,
        limit: API_PAGE_SIZE,
        retry,
        signal,
      }),
    );
    for (const {
      id,
      data: { name, slug },
    } of rows) {
      if (name?.trim() && slug?.trim()) index.set(id, { id, name, slug });
    }
    // Avoid refetching on every request for an unpublished relation.
    return { index, checked: ids };
  }
  const read = brandCache(key, build);
  const cached = await read.catch(() => null);
  if (!cached) return null;
  for (const id of ids) {
    if (!cached.index.has(id) && !cached.checked.has(id)) {
      // Each refresh scans the entire model, including previous misses.
      for (const known of cached.checked) ids.add(known);
      const refreshed = await brandCache(key, build, read).catch(() => null);
      return refreshed?.index ?? null;
    }
  }
  return cached.index;
}

export function toProduct(
  item: ProductRecord,
  shop: ShopSettings,
  roles: ProductRoles | null,
  brands: ReadonlyMap<string, Brand> | null,
): Product {
  const { data } = item;
  const price = catalogueMinorUnits(data.price ?? 0, shop.currency);

  return {
    id: item.id,
    title: text(data.title, "Untitled"),
    slug: data.slug || item.id,
    sku: data.sku ?? "",
    brand: brands?.get(data.brand ?? "") ?? null,
    // A relation stores the related record's id.
    categoryId: blank(data.category),
    description: blank(text(data.description)),
    // The model stores a net price in major units; the app works in minor units.
    price,
    taxRate: resolveTaxRate(
      (data as unknown as Record<string, unknown>)[roles?.taxRate ?? "taxRate"],
      shop.tax,
    ),
    unit: data.unit ?? null,
    packaging: blank(text(data.packaging)),
    available: item.available,
    lowStockThreshold: shop.lowStockThreshold,
    specs: resolveSpecs(data.specs),
    datasheetUrl: blank(data.datasheetUrl),
    tiers: [...(item.priceTiers ?? [])].sort(byMinQty),
    image: mediaUrl(data.image),
    gallery: mediaUrls(data.gallery),
    documents: (data.documents ?? []).flatMap((media) => toMedia(media) ?? []),
    video: toMedia(data.video),
    fromPrice: item.variantPriceRange?.min ?? price,
    hasVariants: item.variantCount > 0,
    variantCount: item.variantCount,
    variants: (item.variants ?? []).map(toVariant),
  };
}

export type StockState = "in" | "low" | "out";

interface ProductQuery {
  categoryId?: string;
  categoryIds?: string[];
  sort?: string;
  limit?: number;
  locale?: string;
}

export async function loadProducts(query: ProductQuery) {
  const { categoryId, categoryIds, locale, sort } = query;
  const [page, shop, roles] = await Promise.all([
    client.commerce.products.catalog({
      modelSlug: PRODUCT_MODEL,
      locale,
      filter: categoryId ? { category: categoryId } : undefined,
      scope: categoryIds
        ? { field: "category", values: categoryIds }
        : undefined,
      sort:
        sort === "price" || sort === "price_asc"
          ? "price"
          : sort === "-price" || sort === "price_desc"
            ? "-price"
            : "title",
      limit: Math.min(50, Math.max(1, Math.trunc(query.limit ?? PAGE_SIZE))),
      retry: retryMode(),
    }),
    fetchShopSettings(),
    fetchProductRoles(PRODUCT_MODEL),
  ]);
  const brands = await loadBrandIndex(
    locale,
    page.items.map(({ record }) => record),
  );
  return {
    items: page.items.map(({ record }) =>
      listingProduct(toProduct(record, shop, roles, brands)),
    ),
    total: page.total,
    hasMore: page.hasMore,
    brandsAvailable: brands !== null,
  };
}

// A sitemap needs all routes. Keep this verified scan off the storefront path.
export async function loadProductSlugs(locale?: string): Promise<string[]> {
  let page: CmssyProductList<ProductData> | null = null;
  const products = await readRecordPages(async (offset) => {
    page = offset
      ? ((await page?.next()) ?? null)
      : await client.commerce.products.list({
          modelSlug: PRODUCT_MODEL,
          locale,
          limit: API_PAGE_SIZE,
          retry: retryMode(),
        });
    return page;
  });
  return products.map(({ data, id }) => data.slug || id);
}

export async function loadProductBySlug(
  slug: string,
  locale?: string,
): Promise<Product | null> {
  const [data, shop, roles] = await Promise.all([
    queryProduct(slug, locale),
    fetchShopSettings(),
    fetchProductRoles(PRODUCT_MODEL),
  ]);
  const raw = data?.public?.model?.records?.items[0];
  if (!raw) return null;
  // Only the custom variant-detail operation returns an untyped JSON scalar.
  const record = { ...raw, data: raw.data as ProductData };
  const read = await readAllVariants(record, async (offset) => {
    const next = await client.graphql.query(
      ProductVariantPageDocument,
      {
        modelSlug: PRODUCT_MODEL,
        filter: { slug },
        locale: locale ?? null,
        offset,
      },
      { retry: retryMode() },
    );
    const item = next?.public?.model?.records?.items[0];
    if (!item) return null;
    return {
      id: item.id,
      variantCount: item.variantCount,
      states: variantStates(item),
      page: item.page,
      head: {
        available: item.available,
        variantPriceRange: item.variantPriceRange,
      },
    };
  });
  if (!read) return null;
  const brands = await loadBrandIndex(locale, [record]);
  return toProduct(
    {
      ...record,
      ...read.head,
      variantCount: read.variants.length,
      variants: read.variants,
    },
    shop,
    roles,
    brands,
  );
}

function queryProduct(slug: string, locale: string | undefined) {
  return client.graphql.query(
    ProductDocument,
    {
      modelSlug: PRODUCT_MODEL,
      filter: { slug },
      locale: locale ?? null,
    },
    { retry: retryMode() },
  );
}

function resolveSpecs(specs: ProductData["specs"]): ProductSpecs | null {
  if (!specs) return null;
  return {
    material: text(specs.material) || undefined,
    dimensions: text(specs.dimensions) || undefined,
    weightKg: specs.weightKg,
    standard: specs.standard,
    operatingTemp: text(specs.operatingTemp) || undefined,
  };
}
