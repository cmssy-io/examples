import type { Product, StockState } from "./catalog";
import { PHONE_FILTER, STARTER_CATALOG } from "./catalog-models";

export type ListingProduct = Pick<
  Product,
  | "id"
  | "path"
  | "title"
  | "sku"
  | "brand"
  | "fromPrice"
  | "unit"
  | "hasVariants"
  | "pricing"
  | "tiers"
  | "image"
  | "gallery"
  | "available"
  | "lowStockThreshold"
>;

// Keep each card compact. Hidden prices must not be sent to the browser.
export function listingProduct(product: Product): ListingProduct {
  const hidden = product.pricing?.kind === "withheld";
  return {
    id: product.id,
    path: product.path,
    title: product.title,
    sku: product.sku,
    brand: product.brand,
    fromPrice: hidden ? 0 : product.fromPrice,
    unit: product.unit,
    hasVariants: product.hasVariants,
    pricing: product.pricing,
    tiers: hidden ? [] : product.tiers.slice(-1),
    image: product.image ?? product.gallery[0] ?? null,
    gallery: [],
    available: product.available,
    lowStockThreshold: product.lowStockThreshold,
  };
}

export type Patch = Partial<
  Record<
    | "q"
    | "brand"
    | "compatible"
    | "stock"
    | "min"
    | "max"
    | "sort"
    | "view"
    | "page",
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
  compatible: "",
  stock: [],
  min: "",
  max: "",
} satisfies Patch;

// Brand pages have no current category. Choosing any category leaves that scope.
export function categoryPath(
  slug: string,
  current: string | null,
  search: string,
) {
  const query =
    slug === current ? search : listingQuery(search, clearListingFilters);
  return `/c/${encodeURIComponent(slug)}${query ? "?" + query : ""}`;
}

export function narrowCategoryPath(slug: string, search: string) {
  return categoryPath(slug, slug, listingQuery(search, { page: "" }));
}

// Back/forward navigation can remount a cached server snapshot. Keep its
// original local arrival time so remounting never restarts the price interval.
const snapshotArrivals = new Map<number, number>();

// Refresh the server data in place, independently of typing and filter changes.
export function schedulePriceRefresh(
  nextChangeAt: string | null,
  serverTime: number,
  refresh: () => void,
) {
  if (!nextChangeAt) return;
  // Account for any difference between the shopper's clock and the server's.
  const remaining = Date.parse(nextChangeAt) - serverTime;
  if (!Number.isFinite(remaining)) return;
  const arrival = snapshotArrivals.get(serverTime) ?? Date.now();
  snapshotArrivals.set(serverTime, arrival);
  if (snapshotArrivals.size > 100) {
    const oldest = snapshotArrivals.keys().next().value;
    if (oldest !== undefined) snapshotArrivals.delete(oldest);
  }
  const deadline = arrival + remaining;
  let timer: ReturnType<typeof setTimeout>;
  function schedule() {
    // Browsers cap a single timer at about 24.8 days.
    const delay = Math.min(Math.max(0, deadline - Date.now()), 2_147_483_647);
    timer = setTimeout(() => {
      if (Date.now() < deadline) schedule();
      else refresh();
    }, delay);
  }
  schedule();
  return () => clearTimeout(timer);
}

export type UpdateListing = (patch: Patch, replace?: boolean) => void;

export function navigateListing(
  router: {
    push: (href: string, options: { scroll: boolean }) => void;
    replace: (href: string, options: { scroll: boolean }) => void;
  },
  draft: { current: string },
  patch: Patch,
  replace = false,
) {
  const query = listingQuery(draft.current, patch);
  if (query === draft.current) return;
  draft.current = query;
  const { pathname } = window.location;
  const href = query ? pathname + "?" + query : pathname;
  if (replace) router.replace(href, { scroll: false });
  else router.push(href, { scroll: false });
  // Keep the filters under the pointer when the sticky toolbar is pinned.
  const start = document.getElementById("listing-start");
  if (start && start.getBoundingClientRect().top < 0) start.scrollIntoView();
}

export function toggle(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
}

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
  return Number.isSafeInteger(minor) && minor <= 2_147_483_647 ? minor : null;
}

export function channelPrice(items: ListingProduct[]) {
  return items.find(
    ({ pricing }) => pricing?.kind === "priced" && pricing.badge === "channel",
  )?.pricing;
}

export const MAX_CATALOG_VALUES = 250;
export const stockStates: StockState[] = ["in", "low", "out"];

export function listingFilters(
  params: Pick<URLSearchParams, "get" | "getAll">,
  factor: number,
  priceVisible = true,
) {
  const sort = params.get("sort");
  return {
    q: params.get("q")?.trim().slice(0, 256) ?? "",
    compatible: PHONE_FILTER ? params.get("compatible") || "" : "",
    brands: STARTER_CATALOG
      ? []
      : [...new Set(params.getAll("brand").filter(Boolean))].slice(
          0,
          MAX_CATALOG_VALUES,
        ),
    stocks: stockStates.filter((state) =>
      params.getAll("stock").includes(state),
    ),
    min: priceVisible ? amount(params.get("min"), factor) : null,
    max: priceVisible ? amount(params.get("max"), factor) : null,
    sort:
      priceVisible && (sort === "price" || sort === "-price")
        ? sort
        : ("title" as const),
    priceVisible,
  } as const;
}

export type ListingSummary = {
  limited: boolean;
  brandsAvailable: boolean;
  devices: Map<string, string>;
  devicesIncomplete: boolean;
  page: number;
  pages: number;
  total: number;
  brandCounts: Map<string, number>;
  stockCounts: Map<StockState, number>;
  names: Map<string, string>;
  bins: number[];
  ceiling: number;
  factor: number;
  currency: string | null;
  priceVisible: boolean;
};

export type Listing = ListingSummary & ReturnType<typeof listingFilters>;
