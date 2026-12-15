import type { Product, StockState } from "../services/catalog";
import { stockState } from "./money";

export type ListingProduct = Pick<
  Product,
  | "id"
  | "slug"
  | "title"
  | "sku"
  | "brand"
  | "fromPrice"
  | "unit"
  | "hasVariants"
  | "tiers"
  | "image"
  | "gallery"
  | "available"
  | "lowStockThreshold"
>;

// Only send card and filter data to the hydrated catalog.
export function listingProduct(product: Product): ListingProduct {
  const {
    id,
    slug,
    title,
    sku,
    brand,
    fromPrice,
    unit,
    hasVariants,
    available,
    lowStockThreshold,
  } = product;
  return {
    id,
    slug,
    title,
    sku,
    brand,
    fromPrice,
    unit,
    hasVariants,
    available,
    lowStockThreshold,
    image: product.image ?? product.gallery[0] ?? null,
    gallery: [],
    tiers: product.tiers.slice(-1),
  };
}

export type Patch = Partial<
  Record<
    "q" | "brand" | "stock" | "min" | "max" | "sort" | "view" | "page",
    string | string[]
  >
>;

export function listingQuery(current: string, patch: Patch): string {
  const params = new URLSearchParams(current);
  if (!("page" in patch) && !("view" in patch)) params.delete("page");
  for (const [key, value] of Object.entries(patch)) {
    params.delete(key);
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item) params.append(key, item);
    }
  }
  return params.toString();
}

export const clearListingFilters = {
  q: "",
  brand: [],
  stock: [],
  min: "",
  max: "",
} satisfies Patch;

export function categoryPath(slug: string, current: string, search: string) {
  const query =
    slug === current ? search : listingQuery(search, clearListingFilters);
  return `/c/${encodeURIComponent(slug)}${query ? "?" + query : ""}`;
}

export function toggle(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ł/g, "l")
    .replace(/[-_/\s]+/g, " ");

// Preserve intermediate text ("1.", "1.0") while keeping the URL numeric.
export function priceInput(value: string) {
  if (!/^\d*([.,]\d*)?$/.test(value)) return null;
  const normalized = value
    .replace(",", ".")
    .replace(/^\./, "0.")
    .replace(/\.$/, "");
  return { value, normalized };
}

function amount(value: string | null, factor: number) {
  if (!value || !/^\d+([.,]\d+)?$/.test(value)) return null;
  const minor = Math.round(Number(value.replace(",", ".")) * factor);
  return Number.isSafeInteger(minor) ? minor : null;
}

export const stockStates: StockState[] = ["in", "low", "out"];

export function filterListing(
  products: ListingProduct[],
  params: Pick<URLSearchParams, "get" | "getAll">,
  factor: number,
) {
  const q = params.get("q")?.trim() ?? "";
  const terms = normalize(q).split(" ").filter(Boolean);
  // Old shared links contain record IDs. Use slugs in new links and names in the UI.
  const slugById = new Map(
    products.flatMap(({ brand }) =>
      brand ? [[brand.id, brand.slug] as const] : [],
    ),
  );
  const brands = [
    ...new Set(
      params
        .getAll("brand")
        .filter(Boolean)
        .map((value) => slugById.get(value) ?? value),
    ),
  ];
  const stocks = stockStates.filter((state) =>
    params.getAll("stock").includes(state),
  );
  const min = amount(params.get("min"), factor);
  const max = amount(params.get("max"), factor);
  const sort = ["price", "-price"].includes(params.get("sort") ?? "")
    ? params.get("sort")!
    : "title";
  const brandCounts = new Map<string, number>();
  const stockCounts = new Map<StockState, number>();
  const prices: number[] = [];
  const matches: ListingProduct[] = [];

  // A facet's counts take the other groups into account, never its own selection.
  for (const product of products) {
    const brand = product.brand?.slug;
    const state =
      product.available === null
        ? null
        : stockState(product.available, product.lowStockThreshold);
    const price = product.fromPrice;
    if (terms.length) {
      const haystack = normalize(
        [product.title, product.sku, product.brand?.name].join(" "),
      );
      if (!terms.every((term) => haystack.includes(term))) continue;
    }
    const brandOk = !brands.length || (brand && brands.includes(brand));
    const stockOk = !stocks.length || (state && stocks.includes(state));
    const priceOk =
      (min === null || price >= min) && (max === null || price <= max);

    if (stockOk && priceOk && brand)
      brandCounts.set(brand, (brandCounts.get(brand) ?? 0) + 1);
    if (brandOk && priceOk && state)
      stockCounts.set(state, (stockCounts.get(state) ?? 0) + 1);
    if (brandOk && stockOk) {
      prices.push(price);
      if (priceOk) matches.push(product);
    }
  }
  // The server provides title order, including for ties.
  if (sort === "price") matches.sort((a, b) => a.fromPrice - b.fromPrice);
  if (sort === "-price") matches.sort((a, b) => b.fromPrice - a.fromPrice);
  return {
    matches,
    hasSearchTerms: terms.length > 0,
    q,
    brands,
    stocks,
    min,
    max,
    sort,
    brandCounts,
    stockCounts,
    prices,
  };
}

export function listingPage(
  matches: ListingProduct[],
  requested: string | null,
  pageSize: number,
) {
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(requested)) || 1));
  return {
    page,
    pages,
    pageItems: matches.slice((page - 1) * pageSize, page * pageSize),
  };
}
