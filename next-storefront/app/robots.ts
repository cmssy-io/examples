import type { MetadataRoute } from "next";
import { isDemoOrigin, siteUrl } from "@/lib/site-url";
import {
  productSnapshot,
  shardIds,
  snapshotEnabled,
} from "@/lib/product-sitemap";
import type { SiteLocales } from "@/lib/locale-path";
import { resolveSiteLocales } from "@/services/site";

export const dynamic = "force-dynamic";

const PRIVATE_PATHS = ["/cart", "/account", "/order"];

function privatePaths({ defaultLocale, locales }: SiteLocales): string[] {
  const prefixes = locales.filter((locale) => locale !== defaultLocale);
  return [
    "/api/",
    ...PRIVATE_PATHS,
    ...prefixes.flatMap((locale) =>
      PRIVATE_PATHS.map((path) => `/${locale}${path}`),
    ),
  ];
}

export default async function robots(): Promise<MetadataRoute.Robots> {
  const baseUrl = siteUrl();

  // Nothing published on a demo host belongs in a search index, and a sitemap
  // would be an invitation - so that branch says one thing and stops.
  if (isDemoOrigin(baseUrl)) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  const site = await resolveSiteLocales();
  const sitemap = `${baseUrl}/sitemap.xml`;
  const snapshot = snapshotEnabled() ? await productSnapshot() : null;
  const shards = snapshot ? shardIds(snapshot.ids.length, snapshot.site) : [];
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",

        disallow: privatePaths(site),
      },
    ],
    sitemap: shards.length
      ? [
          sitemap,
          ...shards.map(({ id }) => `${baseUrl}/sitemap-products-${id}.xml`),
        ]
      : sitemap,
  };
}
