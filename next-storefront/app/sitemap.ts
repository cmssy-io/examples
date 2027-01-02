import type { MetadataRoute } from "next";
import { loadBrands, loadCategories, loadProductPaths } from "@/lib/catalog";
import { localePath } from "@/lib/locale";
import { fetchSiteConfig, resolveSiteLocales } from "@/services/site";
import { listPublicPages } from "@/services/pages";
import {
  languagesFor,
  snapshotEnabled,
  type SitemapContext,
} from "@/lib/product-sitemap";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

async function shopEntries(
  context: SitemapContext,
): Promise<MetadataRoute.Sitemap> {
  const { baseUrl, defaultLocale, locales } = context;
  const [categories, brands, productPaths] = await Promise.all([
    loadCategories(),
    loadBrands(),
    snapshotEnabled() ? [] : loadProductPaths(),
  ]);

  const paths = [
    "/c/all",
    ...categories.map((category) => `/c/${category.slug}`),
    ...brands.map((brand) => `/b/${brand.slug}`),
    ...productPaths,
  ];

  return paths.flatMap((path) =>
    locales.map((locale) => ({
      url: `${baseUrl}${localePath(path, locale, defaultLocale)}`,
      ...(locales.length > 1
        ? { alternates: languagesFor(path, context) }
        : {}),
    })),
  );
}

async function pageEntries(
  context: SitemapContext,
): Promise<MetadataRoute.Sitemap> {
  const { baseUrl, defaultLocale, locales } = context;
  const [pages, siteConfig] = await Promise.all([
    listPublicPages(),
    fetchSiteConfig(),
  ]);

  // `list` returns drafts too, and the 404 page is published like any other.
  // Both belong out of a sitemap; the workspace already says which page is 404.
  const notFoundPageId = siteConfig?.notFoundPageId ?? null;
  const publishedPages = pages.filter(
    (page) => page.publishedAt && page.id !== notFoundPageId,
  );

  return publishedPages.flatMap((page) => {
    const path = page.slug.startsWith("/") ? page.slug : `/${page.slug}`;
    return locales.map((locale) => ({
      url: `${baseUrl}${localePath(path, locale, defaultLocale)}`,
      lastModified: page.updatedAt ?? undefined,
      ...(locales.length > 1
        ? { alternates: languagesFor(path, context) }
        : {}),
    }));
  });
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { defaultLocale, locales } = await resolveSiteLocales();
  const context: SitemapContext = {
    baseUrl: siteUrl(),
    defaultLocale,
    locales,
  };
  const [pages, shop] = await Promise.all([
    pageEntries(context),
    shopEntries(context),
  ]);
  return [...pages, ...shop];
}
