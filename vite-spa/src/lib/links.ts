import type { CmssyBlockContext } from "@cmssy/react";
export type Locale = CmssyBlockContext["locale"];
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
    const query =
      new URL(url, "https://catalog.invalid").searchParams.get("q") ??
      undefined;
    return route[1] === "c"
      ? catalogLink(slug, undefined, query)
      : catalogLink(undefined, slug, query);
  }
  return localizedPath(url, locale);
}
export function supported(url: string, locale?: Locale) {
  return !/^\/(account|cart|checkout)(?:[/?#]|$)/.test(
    localizedPath(url, locale, locale?.default),
  );
}
