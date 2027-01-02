import { cache } from "react";
import {
  mediaAlt,
  mediaUrl,
  mediaUrls,
  type CmssyCatalogOptions,
} from "@cmssy/core";
import { client } from "@/services/gateway";
import {
  CartProductNamesDocument,
  ProductDocument,
  ProductVariantPageDocument,
} from "@/graphql/generated/graphql";
// Generated from the workspace's models by `pnpm types`.
import type {
  CmssyRecordOf,
  Models,
  CmssyLocalized,
  CmssyMedia,
  ProductData,
} from "@/graphql/models";
import { starterSku } from "./starter-sku.mjs";
import { productPath } from "@/lib/category-tree";
import { localizedText } from "@/lib/localized";
import { catalogueMinorUnits, minorUnitFactor } from "@/lib/money";
import { ttlCache } from "@/lib/ttl-cache";
import { listingFilters, stockStates, MAX_CATALOG_VALUES } from "./listing";
import {
  indexRows,
  repriceProduct,
  type ProductPricing,
} from "@/lib/price-overlay";
import {
  fetchProductRoles,
  fetchShopSettings,
  type ProductRoles,
  type ShopSettings,
  type SiteTaxRates,
} from "@/services/site";

export { PRODUCT_MODEL, CATEGORY_MODEL, BRAND_MODEL } from "./catalog-models";
import {
  PRODUCT_MODEL,
  CATEGORY_MODEL,
  BRAND_MODEL,
  STARTER_CATALOG,
  PHONE_FILTER,
  productName,
  productSlug,
  type ShopModels,
} from "./catalog-models";
import { previewSecret } from "@/lib/cmssy/preview-secret";
import { retryMode } from "@/lib/cmssy/retry-mode";
import { readAllVariants, variantStates } from "@/lib/variants";
export const PAGE_SIZE = 20;
export const CATALOG_PAGE_SIZE = 50;
const SCAN_TTL_MS = 60_000;

function catalogClient(secret?: string) {
  return secret ? client.with({ preview: true, draftSecret: secret }) : client;
}

export type Category = {
  id: string;
  name: string;
  slug: string;
  code: string | null;
  image?: string | null;
  description: string | null;
  sortOrder: number | null;
  /** The category above this one, null at the root of the tree. */
  parentId: string | null;
};

export type Brand = {
  id: string;
  name: string;
  slug: string;
  country: string | null;
  website: string | null;
  description: string | null;
  logo: string | null;
};

export type BrandRef = Pick<Brand, "id" | "name" | "slug">;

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

export type Product = {
  id: string;
  title: string;
  slug: string;
  /** The canonical address without the locale: `/catalog/<categories>/<slug>`. */
  path: string;
  sku: string;
  brand: BrandRef | null;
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
  /** Set when a buyer's or a channel's price replaced the catalogue price. */
  pricing?: ProductPricing;
};

type ProductFilter = Models["product"]["filter"];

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

function toCategory({
  id,
  data,
}: CmssyRecordOf<Models["category"]["data"]>): Category {
  return {
    id,
    name: data.name?.trim() || "Unnamed",
    slug: data.slug || id,
    code: blank(data.code),
    image: mediaUrl(data.image),
    description: data.description?.trim() || null,
    sortOrder: data.sortOrder ?? null,
    parentId: blank(data.parent),
  };
}

function toBrand({ id, data }: CmssyRecordOf<Models["brand"]["data"]>): Brand {
  return {
    id,
    name: data.name || "Unnamed",
    slug: data.slug || id,
    country: data.country?.trim() || null,
    website: blank(data.website),
    description: data.description?.trim() || null,
    logo: mediaUrl(data.logo),
  };
}

async function fetchBrands(
  locale: string | undefined,
  secret?: string,
): Promise<Brand[]> {
  if (STARTER_CATALOG) return [];
  const brands: Brand[] = [];
  const { records } = catalogClient(secret);
  for (let guard = 0; guard < 100; guard += 1) {
    const { items, hasMore } = await records.list(BRAND_MODEL, {
      translations: "localized",
      locale,
      limit: CATALOG_PAGE_SIZE,
      offset: brands.length,
      sort: { name: "asc" },
      retry: retryMode(),
    });
    brands.push(...items.map(toBrand));
    if (!hasMore || items.length === 0) break;
  }
  return brands;
}

const MAX_PHONES = 5000;
type Phones = { devices: Map<string, string>; devicesIncomplete: boolean };
const phoneCache = ttlCache<Phones>(SCAN_TTL_MS);

async function fetchPhones(locale?: string, secret?: string): Promise<Phones> {
  const first = await catalogClient(secret).records.list("phones", {
    translations: "localized",
    locale,
    limit: CATALOG_PAGE_SIZE,
    sort: { createdAt: "asc" },
    retry: retryMode(),
  });
  const devices = new Map<string, string>();
  if (first.total > MAX_PHONES) return { devices, devicesIncomplete: true };
  const names = new Set<string>();
  const ambiguous = new Set<string>();
  // Page on an immutable field. Editing a display name must not move a
  // record across the cursor while the dictionary is being read.
  for (let page: typeof first | null = first; page; page = await page.next()) {
    if (page.total !== first.total) throw new Error("Phone count changed");
    for (const { id, data } of page.items) {
      if (devices.has(id) || devices.size >= first.total)
        throw new Error("Phone dictionary changed");
      const name = data.name?.trim() ?? "";
      const key = name.toLowerCase();
      if (!name || names.has(key)) ambiguous.add(key);
      names.add(key);
      devices.set(id, name);
    }
  }
  if (devices.size !== first.total)
    throw new Error("Incomplete phone dictionary");
  for (const [id, name] of devices) {
    if (ambiguous.has(name.toLowerCase())) devices.delete(id);
  }
  const collator = new Intl.Collator(locale || undefined, { numeric: true });
  return {
    devices: new Map([...devices].sort((a, b) => collator.compare(a[1], b[1]))),
    devicesIncomplete: ambiguous.size > 0,
  };
}

async function readPhones(locale?: string, secret?: string): Promise<Phones> {
  try {
    return await (secret
      ? fetchPhones(locale, secret)
      : phoneCache(locale ?? "", () => fetchPhones(locale)));
  } catch {
    // Failed scans are evicted by ttlCache. Keep unfiltered shopping available.
    return { devices: new Map(), devicesIncomplete: true };
  }
}

const brandsCache = ttlCache<Brand[]>(SCAN_TTL_MS);

export function loadBrands(locale?: string): Promise<Brand[]> {
  return brandsCache(locale ?? "", () => fetchBrands(locale));
}

function readBrands(
  locale: string | undefined,
  secret: string | undefined,
): Promise<Brand[]> {
  return secret ? fetchBrands(locale, secret) : loadBrands(locale);
}

async function brandRefs(locale: string | undefined, secret?: string) {
  const brands = await readBrands(locale, secret);
  return new Map<string, BrandRef>(
    brands.map(({ id, name, slug }) => [id, { id, name, slug }]),
  );
}

export async function loadBrandBySlug(
  slug: string,
  locale?: string,
): Promise<Brand | null> {
  const brands = await readBrands(locale, await previewSecret());
  return brands.find((brand) => brand.slug === slug) ?? null;
}

export const loadCategories = cache(fetchCategories);

async function fetchCategories(locale?: string): Promise<Category[]> {
  if (STARTER_CATALOG) return [];
  const categories: Category[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const { items, hasMore } = await client.records.list(CATEGORY_MODEL, {
      translations: "localized",
      locale,
      limit: CATALOG_PAGE_SIZE,
      offset: categories.length,
      sort: { sortOrder: "asc" },
      retry: retryMode(),
    });
    categories.push(...items.map(toCategory));
    if (!hasMore || items.length === 0) break;
  }

  return categories.sort((a, b) => {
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

function toProduct(
  item: ProductRecord,
  shop: ShopSettings,
  roles: ProductRoles | null,
  brands: ReadonlyMap<string, BrandRef>,
  categories: readonly Category[],
): Product {
  const data = item.data as ProductData;
  const brandId = blank(data.brand);
  const price = catalogueMinorUnits(data.price ?? 0, shop.currency);
  const slug = productSlug(item.id, data);
  const categoryId = STARTER_CATALOG ? null : blank(data.category);

  return {
    id: item.id,
    title: text(productName(data), "Untitled"),
    slug,
    path: productPath({ slug, categoryId }, categories),
    sku: data.sku ?? "",
    // A relation stores the related record's id.
    brand: brandId ? (brands.get(brandId) ?? null) : null,
    categoryId,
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

export type ProductQuery = {
  categoryId?: string;
  categoryIds?: readonly string[];
  brandId?: string;
  sort?: string;
  limit?: number;
  locale?: string;
  params?: URLSearchParams;
};

export function productFilter(query: {
  categoryId?: string;
  brandId?: string;
}): ProductFilter {
  const filter: ProductFilter = {};
  if (query.categoryId) filter.category = query.categoryId;
  if (query.brandId) filter.brand = query.brandId;
  return filter;
}

// A category facet counts the entire workspace before its own selection.
// Even a small branch may overflow it when the brand picker is unavailable.
export async function needsSubcategory(
  branchSize: number,
  categoryCount: number,
  params: URLSearchParams,
  locale: string,
) {
  if (branchSize > MAX_CATALOG_VALUES) return true;
  if (
    branchSize <= 1 ||
    categoryCount <= MAX_CATALOG_VALUES ||
    new Set(params.getAll("brand").filter(Boolean)).size <= 1
  )
    return false;
  return (
    (await readBrands(locale, await previewSecret())).length >
    MAX_CATALOG_VALUES
  );
}

export async function loadProducts(
  query: ProductQuery,
  viewer?: { accessToken?: string; channel?: string; currency?: string | null },
) {
  const { locale, categoryIds, params = new URLSearchParams() } = query;
  const secret = await previewSecret();
  const [shop, roles, brands, categories, { devices, devicesIncomplete }] =
    await Promise.all([
      fetchShopSettings(),
      fetchProductRoles(PRODUCT_MODEL),
      brandRefs(locale, secret),
      loadCategories(locale),
      PHONE_FILTER && query.params
        ? readPhones(locale, secret)
        : { devices: new Map<string, string>(), devicesIncomplete: false },
    ]);
  const currencyHint = viewer?.currency ?? shop.currency ?? null;
  const filters = listingFilters(params, minorUnitFactor(currencyHint));
  const brandsAvailable = brands.size <= MAX_CATALOG_VALUES;
  const known = [...brands.values()].filter(
    (brand) => brandsAvailable || filters.brands.includes(brand.slug),
  );
  const bySlug = new Map(known.map(({ slug, id }) => [slug, id]));
  const selected = filters.brands.map((slug) => bySlug.get(slug) ?? "unknown");
  type Options = CmssyCatalogOptions<ShopModels, typeof PRODUCT_MODEL>;
  const categoryScope: Options["scope"] =
    !STARTER_CATALOG && categoryIds?.length
      ? { field: "category", values: categoryIds }
      : undefined;
  const filter: ProductFilter & { compatible?: string } = productFilter(
    STARTER_CATALOG ? {} : query,
  );
  if (filters.compatible) {
    // A stale link must never turn into an unfiltered accessories listing.
    filter.compatible = devices.has(filters.compatible)
      ? filters.compatible
      : "unknown";
  }
  let scope: Options["scope"] = categoryScope;
  let facet: Options["facet"];
  if (!STARTER_CATALOG && query.params && brandsAvailable) {
    facet = {
      field: "brand",
      values: selected,
      labels: filters.q
        ? Object.fromEntries(
            known.map(({ id, name }) => [id, name.slice(0, 256)]),
          )
        : undefined,
    };
  } else if (selected.length === 1 && !filter.brand) {
    // A menu link can still select a brand even without a facet dictionary.
    filter.brand = selected[0];
  } else if (selected.length) {
    // Count categories within the selected brands, never all 251+ brands.
    scope = { field: "brand", values: selected };
    facet = categoryScope;
  }
  const limit = Math.max(
    1,
    Math.min(CATALOG_PAGE_SIZE, Math.trunc(query.limit || PAGE_SIZE)),
  );
  const last = Math.floor(10_000 / limit) + 1;
  const rawPage = Number(params.get("page"));
  const requested =
    Number.isSafeInteger(rawPage) && rawPage > 0 ? Math.min(last, rawPage) : 1;
  const sort = query.sort ?? filters.sort;
  const read = (page: number, prices = filters) =>
    catalogClient(secret).commerce.products.catalog({
      modelSlug: PRODUCT_MODEL,
      filter,
      locale,
      channel: viewer?.channel,
      accessToken: viewer?.accessToken,
      search: filters.q || undefined,
      sort: sort === "price" || sort === "-price" ? sort : "title",
      scope,
      facet,
      stockStates: filters.stocks,
      priceMin: prices.min ?? undefined,
      priceMax: prices.max ?? undefined,
      limit,
      offset: (page - 1) * limit,
      retry: retryMode(),
    });
  let page = requested;
  let data = await read(page);
  // A probe may be stale or missing. Bounds are expressed in the currency
  // returned by the catalogue, even if the first page matched nothing.
  const currency = data.currency ?? currencyHint;
  const factor = minorUnitFactor(currency);
  const prices = listingFilters(params, factor);
  if (
    !data.priceWithheld &&
    (prices.min !== filters.min || prices.max !== filters.max)
  ) {
    data = await read(page, prices);
  }
  if ((page - 1) * limit >= data.total) {
    page = Math.max(1, Math.ceil(data.total / limit));
    if (data.total) data = await read(page, prices);
    // A second deletion can invalidate even the corrected page. Page one
    // remains valid, including for an empty catalogue.
    if (page > 1 && (page - 1) * limit >= data.total) {
      page = 1;
      if (data.total) data = await read(page, prices);
    }
  }
  const { priceWithheld, nextChangeAt, serverTime, facets, total } = data;
  const overlay =
    priceWithheld || viewer?.accessToken || viewer?.channel
      ? {
          rows: indexRows(
            data.items.flatMap(({ price }) => (price ? [price] : [])),
          ),
          withheld: priceWithheld,
          nextChangeAt,
          channelCurrency:
            viewer?.channel && currency !== shop.currency ? currency : null,
        }
      : null;
  return {
    items: data.items.map(({ record }) =>
      repriceProduct(
        toProduct(record, shop, roles, brands, categories),
        overlay,
      ),
    ),
    brandsAvailable,
    devices,
    devicesIncomplete,
    limited: total > last * limit,
    total,
    page,
    pages: Math.min(last, Math.max(1, Math.ceil(total / limit))),
    priceVisible: !priceWithheld,
    factor,
    currency,
    nextChangeAt,
    serverTime,
    ceiling: Math.max(1, facets.ceiling),
    bins: facets.bins,
    names: new Map(known.map(({ slug, name }) => [slug, name])),
    brandCounts: new Map(
      known.flatMap(({ slug, id }) =>
        facets.values[id] ? [[slug, facets.values[id]] as const] : [],
      ),
    ),
    stockCounts: new Map(
      stockStates.flatMap((state) =>
        facets.stock[state] ? [[state, facets.stock[state]] as const] : [],
      ),
    ),
  };
}

export async function localizedProductNames(
  locale: string,
  ids: string[],
): Promise<Record<string, string>> {
  const secret = await previewSecret();
  const names: Record<string, string> = {};
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += CATALOG_PAGE_SIZE) {
    const result = await catalogClient(secret).graphql.query(
      CartProductNamesDocument,
      {
        ids: unique.slice(i, i + CATALOG_PAGE_SIZE),
        locale,
        previewSecret: secret ?? null,
      },
      { retry: retryMode() },
    );
    for (const { id, data } of result.public.model.recordsByIds) {
      const title = text(productName(data));
      if (title) names[id] = title;
    }
  }
  return names;
}

// Only the sitemap needs every published path. Never walk products for UI.
export async function loadProductPaths(locale?: string): Promise<string[]> {
  const [categories, first] = await Promise.all([
    loadCategories(locale),
    client.commerce.products.list({
      modelSlug: PRODUCT_MODEL,
      locale,
      limit: CATALOG_PAGE_SIZE,
      retry: retryMode(),
    }),
  ]);
  const paths: string[] = [];
  const seen = new Set<string>();
  for (let page: typeof first | null = first; page; page = await page.next()) {
    if (page.total !== first.total)
      throw new Error("Catalogue changed during sitemap generation");
    for (const { id, data } of page.items) {
      if (seen.has(id) || seen.size >= first.total)
        throw new Error("Catalogue changed during sitemap generation");
      seen.add(id);
      if (STARTER_CATALOG && !starterSku(data)) continue;
      paths.push(
        productPath(
          {
            slug: productSlug(id, data),
            categoryId: STARTER_CATALOG
              ? null
              : blank((data as ProductData).category),
          },
          categories,
        ),
      );
    }
  }
  if (seen.size !== first.total)
    throw new Error("Incomplete catalogue sitemap");
  return paths;
}

export async function loadProductBySlug(
  slug: string,
  locale?: string,
  overlay?: (
    record: ProductRecord,
    tax: SiteTaxRates | null,
  ) => Promise<ProductRecord>,
  readCategories: (locale?: string) => Promise<Category[]> = loadCategories,
): Promise<Product | null> {
  const secret = await previewSecret();
  const [result, shop, roles, brands, categories] = await Promise.all([
    queryProduct(slug, locale, secret),
    fetchShopSettings(),
    fetchProductRoles(PRODUCT_MODEL),
    brandRefs(locale, secret),
    readCategories(locale),
  ]);
  if (!result) return null;
  const { record, lookup } = result;
  const read = await readAllVariants(record, async (offset) => {
    const next = await catalogClient(secret).graphql.query(
      ProductVariantPageDocument,
      {
        modelSlug: PRODUCT_MODEL,
        ...lookup,
        locale: locale ?? null,
        offset,
        previewSecret: secret ?? null,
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
  const shown = overlay ? await overlay(record, shop.tax) : record;
  const product = toProduct(
    {
      ...shown,
      ...read.head,
      variantCount: read.variants.length,
      variants: read.variants,
    },
    shop,
    roles,
    brands,
    categories,
  );
  // The address is the saved record's: an editor's unsaved slug or category
  // must not move the page it is typing on.
  const stored = record.data as ProductData;
  return {
    ...product,
    path: productPath(
      {
        slug: productSlug(record.id, stored),
        categoryId: STARTER_CATALOG ? null : blank(stored.category),
      },
      categories,
    ),
  };
}

async function queryProduct(
  slug: string,
  locale: string | undefined,
  secret: string | undefined,
) {
  const gateway = catalogClient(secret);
  let lookup: { filter: ProductFilter } | { sku: string } = {
    filter: { slug },
  };
  if (STARTER_CATALOG) {
    // Starter records have no URL field. The ID is stable across SKU edits.
    // Re-read through the configured model and require the very same record.
    if (!/^[a-f0-9]{24}$/.test(slug)) return null;
    const rows = await gateway.graphql.query(
      CartProductNamesDocument,
      { ids: [slug], locale: locale ?? "", previewSecret: secret ?? null },
      { retry: retryMode() },
    );
    const row = rows.public.model.recordsByIds[0];
    const sku = starterSku(row?.data);
    if (row?.id !== slug || !sku) return null;
    lookup = { sku };
  }
  const data = await gateway.graphql.query(
    ProductDocument,
    {
      modelSlug: PRODUCT_MODEL,
      ...lookup,
      locale: locale ?? null,
      previewSecret: secret ?? null,
    },
    { retry: retryMode() },
  );
  const record = data?.public?.model?.records?.items[0];
  if (!record || (STARTER_CATALOG && record.id !== slug)) return null;
  return { record, lookup };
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
