import { localePath } from "./locale-path";

export type RouteQuery = Record<string, string | string[] | undefined>;

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The product's slug: the last segment of `/catalog/...`. */
export function requestedProductSlug(segments: readonly string[]): string {
  return decodeSegment(segments.at(-1) ?? "");
}

export function queryString(query: RouteQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) params.append(key, item);
    }
  }
  const search = params.toString();
  return search ? `?${search}` : "";
}

/** The canonical address in the visitor's language, the query string kept. */
export function productUrl(
  canonical: string,
  query: RouteQuery,
  locale: string,
  defaultLocale: string,
): string {
  return `${localePath(canonical, locale, defaultLocale)}${queryString(query)}`;
}

/**
 * Where `/catalog/...` has to send the visitor, or null when the requested
 * path already is the product's canonical one.
 */
export function productRedirect({
  segments,
  canonical,
  query,
  locale,
  defaultLocale,
}: {
  segments: readonly string[];
  canonical: string;
  query: RouteQuery;
  locale: string;
  defaultLocale: string;
}): string | null {
  const requested = `/catalog/${segments
    .map((segment) => encodeURIComponent(decodeSegment(segment)))
    .join("/")}`;
  if (requested === canonical) return null;
  return productUrl(canonical, query, locale, defaultLocale);
}
