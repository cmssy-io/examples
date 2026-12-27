import { createCmssyPage } from "@cmssy/next/server";
import { notFound } from "next/navigation";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";
import { Demo, metadata as copy } from "@/blocks/site";
import {
  fetchPageMeta,
  resolveSiteLocales,
  splitLocaleFromPath,
} from "@cmssy/core/internal";
import { retryMode } from "@/lib/retry-mode";
import { draftMode } from "next/headers";
import type { Metadata } from "next";

type Route = { params: Promise<{ path?: string[] }> };
export async function generateMetadata({ params }: Route): Promise<Metadata> {
  const { path = [] } = await params;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = host ? new URL("https://" + host) : undefined;
  const canonical = origin
    ? new URL("/" + path.map(encodeURIComponent).join("/"), origin)
    : undefined;
  let title = copy.title,
    description = copy.description;
  let keywords: string[] | undefined;
  if (cmssy) {
    const options = { retry: retryMode() };
    const locales = await resolveSiteLocales(cmssy, options);
    const route = splitLocaleFromPath(path, locales);
    const meta = await fetchPageMeta(cmssy, route.path, options);
    const local = (
      value: string | Record<string, string> | null | undefined,
    ) =>
      typeof value === "string"
        ? value.trim()
        : value?.[route.locale]?.trim() ||
          value?.[locales.defaultLocale]?.trim();
    title =
      local(meta?.seoTitle) ||
      (path.length ? local(meta?.displayName) : undefined) ||
      title;
    description = local(meta?.seoDescription) || description;
    keywords = meta?.seoKeywords ?? undefined;
  }
  const images = [{ url: "/social.jpg", width: 1200, height: 630, alt: title }];
  return {
    title,
    description,
    keywords,
    metadataBase: origin,
    alternates: canonical ? { canonical } : undefined,
    robots: (await draftMode()).isEnabled
      ? { index: false, follow: false }
      : undefined,
    openGraph: { title, description, type: "website", url: canonical, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}
export const dynamic = "force-dynamic";
async function Sample({ params }: Route) {
  if ((await params).path?.length) notFound();
  return <Demo />;
}
const Page = cmssy
  ? createCmssyPage(cmssy, blocks, {
      appContext: async () => ({ preview: (await draftMode()).isEnabled }),
    })
  : Sample;
export default Page;
