import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { snapshotScope } from "./product-snapshot.mjs";
import { localePath, type SiteLocales } from "./locale-path";

export interface SitemapContext extends SiteLocales {
  baseUrl: string;
}

export function languagesFor(
  path: string,
  { baseUrl, defaultLocale, locales }: SitemapContext,
) {
  return {
    languages: {
      ...Object.fromEntries(
        locales.map((locale) => [
          locale,
          `${baseUrl}${localePath(path, locale, defaultLocale)}`,
        ]),
      ),
      "x-default": `${baseUrl}${localePath(path, defaultLocale, defaultLocale)}`,
    },
  };
}

export function snapshotEnabled() {
  return process.env.CMSSY_PRODUCT_SITEMAP === "build";
}

// This file travels with the app, never under public/. Fail closed if a
// deployment reuses build output with different delivery settings.
export async function productSnapshot(): Promise<{
  ids: string[];
  site: SiteLocales;
}> {
  const snapshot = JSON.parse(
    await readFile(process.cwd() + "/build/product-sitemap.json", "utf8"),
  );
  if (
    !isDeepStrictEqual(snapshot.scope, snapshotScope()) ||
    !Array.isArray(snapshot.site?.locales) ||
    !snapshot.site.locales.length ||
    !snapshot.site.locales.includes(snapshot.site.defaultLocale) ||
    !Array.isArray(snapshot.ids) ||
    !snapshot.ids.every(
      (id: unknown) => typeof id === "string" && /^[a-f0-9]{24}$/.test(id),
    )
  ) {
    throw new Error("Rebuild the product sitemap for this workspace");
  }
  return snapshot;
}

export function shardSize({ locales }: SiteLocales) {
  // Bound both URLs and the number of alternate links in a response.
  return Math.max(1, Math.floor(4000 / locales.length ** 2));
}

export function shardIds(count: number, locales: SiteLocales) {
  return Array.from(
    { length: Math.ceil(count / shardSize(locales)) },
    (_, id) => ({ id }),
  );
}
