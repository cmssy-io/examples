import { PublicPagesByTypeDocument } from "../graphql/generated/graphql";
import { retryMode } from "../lib/cmssy/retry-mode";
import { localizedText } from "../lib/localized";
import { client } from "./gateway";

export interface Post {
  id: string;
  slug: string;
  fullSlug: string;
  title: string;
  summary: string;
  publishedAt: string | null;
}

export interface LoadPostsOptions {
  parentSlug: string;
  limit: number;
  locale?: string;
  defaultLocale?: string;
}

export async function loadPosts(options: LoadPostsOptions): Promise<Post[]> {
  // Keep raw language maps so whitespace-only translations fall back, too.
  const data = await client.graphql.query(
    PublicPagesByTypeDocument,
    {
      parentSlug: options.parentSlug,
      locale: options.locale ?? options.defaultLocale,
      limit: Math.min(50, Math.max(1, options.limit)),
      offset: 0,
    },
    { retry: retryMode() },
  );
  const locale = { locale: options.locale, defaultLocale: options.defaultLocale };
  const items = data?.public?.page?.byType?.items ?? [];
  return items.map((item) => ({
    id: item.id,
    slug: item.slug,
    fullSlug: item.fullSlug,
    title:
      localizedText(item.seoTitle, locale) ||
      localizedText(item.displayName, locale),
    summary: localizedText(item.seoDescription, locale),
    publishedAt: item.publishedAt,
  }));
}
