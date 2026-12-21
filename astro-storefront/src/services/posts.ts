import { retryMode } from "../lib/cmssy/retry-mode";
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
  const { items } = await client.pages.list({
    parent: options.parentSlug,
    limit: Math.min(50, Math.max(1, options.limit)),
    locale: options.locale ?? options.defaultLocale,
    retry: retryMode(),
  });
  return items.map(
    ({
      id,
      slug,
      fullSlug,
      seoTitle,
      displayName,
      seoDescription,
      publishedAt,
    }) => ({
      id,
      slug,
      fullSlug,
      title: seoTitle?.trim() || displayName.trim(),
      summary: seoDescription?.trim() ?? "",
      publishedAt,
    }),
  );
}
