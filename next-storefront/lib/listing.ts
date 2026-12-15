import type { Product, StockState } from "./catalog";
import { stockState } from "./money";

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

// Keep the interactive index compact. Hidden prices must not be sent to the browser.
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

type Patch = Partial<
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

export function updateListing(patch: Patch, replace = false) {
  const { pathname, search } = window.location;
  const query = listingQuery(search, patch);
  const href = query ? pathname + "?" + query : pathname;
  if (href === pathname + search) return;
  if (replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  // Keep the filters under the pointer when the sticky toolbar is pinned.
  const start = document.getElementById("listing-start");
  if (start && start.getBoundingClientRect().top < 0) start.scrollIntoView();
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

export function channelPrice(items: ListingProduct[]) {
  return items.find(
    ({ pricing }) => pricing?.kind === "priced" && pricing.badge === "channel",
  )?.pricing;
}

export const stockStates: StockState[] = ["in", "low", "out"];

export function filterListing(
  products: ListingProduct[],
  params: Pick<URLSearchParams, "get" | "getAll">,
  factor: number,
) {
  const q = params.get("q")?.trim() ?? "";
  const terms = normalize(q).split(" ").filter(Boolean);
  const brands = [...new Set(params.getAll("brand").filter(Boolean))];
  const stocks = stockStates.filter((state) =>
    params.getAll("stock").includes(state),
  );
  const priceVisible = !products.some(
    (item) => item.pricing?.kind === "withheld",
  );
  const min = priceVisible ? amount(params.get("min"), factor) : null;
  const max = priceVisible ? amount(params.get("max"), factor) : null;
  const sort =
    priceVisible && ["price", "-price"].includes(params.get("sort") ?? "")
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
      if (priceVisible) prices.push(price);
      if (priceOk) matches.push(product);
    }
  }
  // The server provides title order, including for ties.
  if (sort === "price") matches.sort((a, b) => a.fromPrice - b.fromPrice);
  if (sort === "-price") matches.sort((a, b) => b.fromPrice - a.fromPrice);
  return {
    matches,
    q,
    brands,
    stocks,
    min,
    max,
    sort,
    priceVisible,
    brandCounts,
    stockCounts,
    prices,
  };
}
