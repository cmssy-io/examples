import type { MetadataRoute } from "next";
import { notFound } from "next/navigation";
import { localePath } from "@/lib/locale-path";
import {
  languagesFor,
  productSnapshot,
  shardIds,
  shardSize,
  snapshotEnabled,
} from "@/lib/product-sitemap";
import { siteUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

export async function generateSitemaps() {
  if (!snapshotEnabled()) return [];
  const { ids, site } = await productSnapshot();
  return shardIds(ids.length, site);
}

export default async function sitemap({
  id,
}: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const key = await id;
  if (!snapshotEnabled() || !/^(0|[1-9]\d*)$/.test(key)) notFound();
  const { ids, site } = await productSnapshot();
  const size = shardSize(site);
  const start = Number(key) * size;
  if (start >= ids.length) notFound();
  const context = { ...site, baseUrl: siteUrl() };
  return ids.slice(start, start + size).flatMap((record) => {
    const path = `/catalog/${record}`;
    return site.locales.map((locale) => ({
      url: context.baseUrl + localePath(path, locale, site.defaultLocale),
      ...(site.locales.length > 1
        ? { alternates: languagesFor(path, context) }
        : {}),
    }));
  });
}
