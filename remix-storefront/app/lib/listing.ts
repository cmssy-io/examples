import type { Product, StockState } from "../services/catalog";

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

type ListingChange = Patch | { toggle: "stock" | "brand"; value: string };

// Blur and click can both fire before the router commits either navigation.
// Keep a single draft for the catalog, including legacy brand ID normalization.
export function listingUpdates(
  current: string,
  filters: Pick<ReturnType<typeof listingFilters>, "brands" | "stocks">,
) {
  let query = current;
  const selected: Record<"brand" | "stock", string[]> = {
    brand: filters.brands,
    stock: filters.stocks,
  };
  return (change: ListingChange) => {
    const patch: Patch =
      "toggle" in change
        ? { [change.toggle]: toggle(selected[change.toggle], change.value) }
        : change;
    const next = listingQuery(query, patch);
    if (query === next) return;
    query = next;
    for (const field of ["brand", "stock"] as const) {
      if (field in patch)
        selected[field] = new URLSearchParams(next).getAll(field);
    }
    return next;
  };
}

export const clearListingFilters = {
  q: "",
  brand: [],
  stock: [],
  min: "",
  max: "",
} satisfies Patch;

export function categoryPath(
  slug: string,
  current: string,
  search: string,
  keepBrands = false,
) {
  const query =
    slug === current
      ? search
      : listingQuery(
          search,
          keepBrands
            ? {
                ...clearListingFilters,
                brand: new URLSearchParams(search).getAll("brand"),
              }
            : clearListingFilters,
        );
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
export function priceInput(value: string, factor: number) {
  if (!/^\d*([.,]\d*)?$/.test(value)) return null;
  const normalized = value
    .replace(",", ".")
    .replace(/^\./, "0.")
    .replace(/\.$/, "");
  if (normalized && amount(normalized, factor) === null) return null;
  return { value, normalized };
}

function amount(value: string | null, factor: number) {
  if (!value || !/^\d+([.,]\d+)?$/.test(value)) return null;
  const minor = Math.round(Number(value.replace(",", ".")) * factor);
  return Number.isSafeInteger(minor) && minor <= 2_147_483_647 ? minor : null;
}

export const MAX_CATALOG_VALUES = 250;
export const MAX_SEARCH_LENGTH = 256;
export const stockStates: StockState[] = ["in", "low", "out"];

export function listingFilters(
  params: Pick<URLSearchParams, "get" | "getAll">,
  brandsById: ReadonlyMap<string, { slug: string }> | null,
  factor: number,
) {
  const q = params.get("q")?.trim().slice(0, MAX_SEARCH_LENGTH) ?? "";
  const sort = params.get("sort");
  const order: "price" | "-price" | "title" =
    sort === "price" || sort === "-price" ? sort : "title";
  return {
    q,
    hasSearchTerms: !!normalize(q).trim(),
    brands: [
      ...new Set(
        params
          .getAll("brand")
          .filter(Boolean)
          .map((value) => brandsById?.get(value)?.slug ?? value),
      ),
    ].slice(0, MAX_CATALOG_VALUES),
    stocks: stockStates.filter((state) =>
      params.getAll("stock").includes(state),
    ),
    min: amount(params.get("min"), factor),
    max: amount(params.get("max"), factor),
    sort: order,
  };
}

export function lastCatalogPage(pageSize: number) {
  return 1 + Math.floor(10_000 / pageSize);
}

export function listingPage(requested: string | null, pageSize: number) {
  const value = Number(requested);
  return Math.min(
    lastCatalogPage(pageSize),
    Number.isSafeInteger(value) && value > 0 ? value : 1,
  );
}

export function refreshPrices(nextChangeAt: string | null, serverTime: number) {
  if (!nextChangeAt) return;
  const remaining = Date.parse(nextChangeAt) - serverTime;
  if (!Number.isFinite(remaining) || remaining <= 0) return;
  const deadline = Date.now() + remaining;
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(
      () => {
        if (Date.now() < deadline) schedule();
        else window.location.reload();
      },
      Math.min(Math.max(0, deadline - Date.now()), 2_147_483_647),
    );
  }
  schedule();
  window.addEventListener("pageshow", schedule);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("pageshow", schedule);
  };
}
