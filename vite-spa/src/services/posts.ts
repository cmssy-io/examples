import type { Locales } from "./catalog";
import { client } from "./gateway";

export interface Post {
  id: string;
  slug: string;
  fullSlug: string;
  title: string;
  summary: string;
  publishedAt: string | null;
}

export async function loadPosts(
  locales: Locales,
  options: { parentSlug: string; limit: number },
): Promise<Post[]> {
  const { items } = await client.pages.list({
    parent: options.parentSlug,
    locale: locales.current,
    limit: Math.min(50, Math.max(1, options.limit)),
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
      title: seoTitle || displayName,
      summary: seoDescription ?? "",
      publishedAt,
    }),
  );
}
