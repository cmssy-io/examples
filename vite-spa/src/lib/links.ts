import type { CmssyBlockContext } from "@cmssy/react";
export type Locale = CmssyBlockContext["locale"];
export const CATALOG_PAGE_SIZE = 20;
export const MAX_CATALOG_PAGE = Math.floor(10_000 / CATALOG_PAGE_SIZE) + 1;

export function catalogPage(params: URLSearchParams) {
  const page = Number(params.get("page"));
  return Number.isInteger(page) && page > 0 && page <= MAX_CATALOG_PAGE
    ? page
    : 1;
}

export function catalogLink(
  category?: string,
  product?: string,
  query?: string,
  page = 1,
) {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (product) params.set("product", product);
  if (query) params.set("q", query);
  if (page > 1) params.set("page", String(page));
  return "#catalog" + (params.size ? "?" + params.toString() : "");
}

export function catalogCorrection(
  page: number,
  total: number,
  category?: string,
  search?: string,
) {
  const last = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
  if (page > last) return catalogLink(category, undefined, search, last);
}

export function localizedPath(
  url: string,
  locale?: Locale,
  target = locale?.current,
) {
  if (!locale || !target || !/^\/(?!\/)/.test(url)) return url;
  const first = url.slice(1).split(/[/?#]/)[0];
  const bare =
    first && first !== locale.default && locale.enabled.includes(first)
      ? url.slice(first.length + 1)
      : url;
  const path = bare.startsWith("/") ? bare : "/" + bare;
  return target === locale.default
    ? path
    : "/" + target + (path === "/" ? "" : path);
}

export function link(url: string, locale?: Locale) {
  if (!/^\/(?!\/)/.test(url)) return url;
  const path = localizedPath(url, locale, locale?.default)
    .split(/[?#]/)[0]!
    .replace(/\/+$/, "");
  if (path === "/quick-order") return "#catalog?search";
  const route = path.match(/^\/(c|p)\/([^/]+)$/);
  if (route) {
    let slug: string;
    try {
      slug = decodeURIComponent(route[2]!);
    } catch {
      return url;
    }
    const params = new URL(url, "https://catalog.invalid").searchParams;
    const query = params.get("q") ?? undefined;
    const page = catalogPage(params);
    return route[1] === "c"
      ? catalogLink(slug, undefined, query, page)
      : catalogLink(undefined, slug, query, page);
  }
  return localizedPath(url, locale);
}
export function supported(url: string, locale?: Locale) {
  return !/^\/(account|cart|checkout)(?:[/?#]|$)/.test(
    localizedPath(url, locale, locale?.default),
  );
}
