import { readRecordPages } from "../lib/record-pages";
import { createCmssyClient, mediaAlt, mediaUrl, mediaUrls } from "@cmssy/core";
import { cmssy } from "../../cmssy.config";
import {
  ProductDocument,
  ProductVariantPageDocument,
  PublicModelProductsDocument,
  PublicModelRecordsDocument,
} from "../graphql/generated/graphql";
// Generated from the workspace's models by `pnpm types`.
import type {
  CategoryData,
  BrandData,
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

const client = createCmssyClient(cmssy);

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

type RecordRow = { id: string; data: unknown };

/**
 * These queries carry a locale, so the field usually arrives resolved - but the
 * delivery API answers with the whole map whenever it does not, and a record
 * missing this language falls back to whichever one it has.
 */
function text(value: CmssyLocalized | undefined, fallback = ""): string {
  return localizedText(value, { fallback });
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

function toCategory(row: RecordRow): Category {
  // The one cast in the file: `data` is a JSON scalar on the wire, and
  // `CategoryData` is generated from the model (pnpm types).
  const data = row.data as CategoryData;
  return {
    id: row.id,
    name: text(data.name, "Unnamed"),
    slug: data.slug || row.id,
    image: mediaUrl(data.image),
    parentId: blank(data.parent),
    code: blank(data.code),
    description: blank(text(data.description)),
    sortOrder: data.sortOrder ?? null,
  };
}

function modelRows(modelSlug: string, sort: string, locale?: string) {
  const retry = retryMode();
  // Bound optional brand enrichment, including all pages and retries.
  // Build jobs have a longer delivery retry budget.
  const signal =
    modelSlug === "brand"
      ? AbortSignal.timeout(retry === "build" ? 210_000 : 8_000)
      : undefined;
  return readRecordPages<RecordRow>(async (offset) => {
    const data = await client.queryScoped(
      PublicModelRecordsDocument,
      {
        modelSlug,
        locale: locale ?? null,
        limit: API_PAGE_SIZE,
        offset,
        sort,
      },
      { retry, signal },
    );
    return data?.public?.model?.records;
  });
}

const categoryRows = ttlCache<RecordRow[]>(SCAN_TTL_MS);
export async function loadCategories(locale?: string): Promise<Category[]> {
  const items = await categoryRows(locale ?? "", () =>
    modelRows(CATEGORY_MODEL, "sortOrder_asc", locale),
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
  data: unknown;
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
async function loadBrandIndex(
  locale: string | undefined,
  products: ProductRecord[],
) {
  const key = locale ?? "";
  const ids = new Set<string>();
  for (const row of products) {
    const id = (row.data as ProductData).brand;
    if (id) ids.add(id);
  }
  async function build() {
    const index = new Map<string, Brand>();
    for (const { id, data } of await modelRows("brand", "name_asc", locale)) {
      const { name, slug } = data as BrandData;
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

function toProduct(
  item: ProductRecord,
  shop: ShopSettings,
  roles: ProductRoles | null,
  brands: ReadonlyMap<string, Brand> | null,
): Product {
  const data = item.data as ProductData;
  const price = Math.round((data.price ?? 0) * 100);

  return {
    id: item.id,
    title: text(data.title, "Untitled"),
    slug: data.slug || item.id,
    sku: data.sku ?? "",
    brand: brands?.get(data.brand ?? "") ?? null,
    // A relation stores the related record's id.
    categoryId: blank(data.category),
    description: blank(text(data.description)),
    // The model stores a net price in major units; the app works in cents.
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

export type ProductQuery = {
  categoryId?: string;
  brand?: string;
  search?: string;
  sort?: string;
  page?: number;
  limit?: number;
  stockState?: StockState;

  locale?: string;
};

export type ProductPage = {
  items: Product[];
  total: number;
  hasMore: boolean;
};

export function sortProducts(
  items: Product[],
  sort: string | undefined,
): Product[] {
  const sorted = [...items];
  if (sort === "price" || sort === "price_asc")
    sorted.sort((a, b) => a.fromPrice - b.fromPrice);
  else if (sort === "-price" || sort === "price_desc")
    sorted.sort((a, b) => b.fromPrice - a.fromPrice);
  else sorted.sort((a, b) => a.title.localeCompare(b.title));
  return sorted;
}

async function queryProducts(vars: {
  filter?: Record<string, unknown>;
  stockState?: StockState;
  locale?: string;
  limit?: number;
  offset?: number;
}) {
  const data = await client.queryScoped(
    PublicModelProductsDocument,
    {
      modelSlug: PRODUCT_MODEL,
      filter: vars.filter ?? {},
      stockState: vars.stockState ?? null,
      locale: vars.locale ?? null,
      limit: vars.limit ?? API_PAGE_SIZE,
      offset: vars.offset ?? 0,
    },
    { retry: retryMode() },
  );
  return data?.public?.model?.records;
}

// Cache model rows separately. A temporary brand failure must not poison
// the product cache or prevent a later request from resolving the names.
const scanCache = ttlCache<ProductRecord[]>(SCAN_TTL_MS);
async function scanProducts(
  filter: Record<string, unknown>,
  stockState: StockState | undefined,
  locale: string | undefined,
) {
  const key = JSON.stringify([filter, stockState ?? "", locale ?? ""]);
  const [items, shop, roles] = await Promise.all([
    scanCache(key, () =>
      readRecordPages<ProductRecord>((offset) =>
        queryProducts({
          filter,
          stockState,
          locale,
          limit: API_PAGE_SIZE,
          offset,
        }),
      ),
    ),
    fetchShopSettings(),
    fetchProductRoles(PRODUCT_MODEL),
  ]);
  const brands = await loadBrandIndex(locale, items);
  return {
    items: items.map((item) => toProduct(item, shop, roles, brands)),
    brandsAvailable: brands !== null,
  };
}

function productFilter(query: {
  categoryId?: string;
  brand?: string;
}): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (query.categoryId) filter.category = query.categoryId;
  if (query.brand) filter.brand = query.brand;
  return filter;
}

function matchesSearch(product: Product, needle: string): boolean {
  return [product.title, product.sku, product.brand?.name ?? ""]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export async function loadProducts(query: ProductQuery): Promise<ProductPage> {
  const page = Math.max(1, query.page ?? 1);
  const limit = Math.max(1, query.limit ?? PAGE_SIZE);
  const offset = (page - 1) * limit;
  const needle = query.search?.trim().toLowerCase();
  const { items: all } = await scanProducts(
    productFilter(query),
    query.stockState,
    query.locale,
  );
  const sorted = sortProducts(
    needle ? all.filter((product) => matchesSearch(product, needle)) : all,
    query.sort,
  );
  const items = sorted.slice(offset, offset + limit);
  return {
    items,
    total: sorted.length,
    hasMore: offset + items.length < sorted.length,
  };
}

export function loadCatalog(locale?: string) {
  return scanProducts({}, undefined, locale);
}
export async function loadAllProducts(locale?: string): Promise<Product[]> {
  return (await loadCatalog(locale)).items;
}

export async function loadProductSlugs(locale?: string): Promise<string[]> {
  const products = await loadAllProducts(locale);
  return products.map((product) => product.slug);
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
  const record = data?.public?.model?.records?.items[0];
  if (!record) return null;
  const read = await readAllVariants(record, async (offset) => {
    const next = await client.queryScoped(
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
  return client.queryScoped(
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
