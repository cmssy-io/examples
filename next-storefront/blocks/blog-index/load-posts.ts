import type { PageItem } from "@cmssy/core";
import { client } from "@/services/gateway";
import { retryMode } from "@/lib/cmssy/retry-mode";

export type Post = PageItem;
export type PostsResult = { items: Post[]; hasMore: boolean };

export async function loadPosts({
  parentSlug,
  limit,
  locale,
}: {
  parentSlug: string;
  limit: number;
  locale?: string;
}): Promise<PostsResult> {
  if (typeof window !== "undefined") {
    throw new Error("loadPosts is server-only");
  }
  const { items, hasMore } = await client.pages.list({
    parent: parentSlug,
    locale,
    limit: Math.min(50, Math.max(1, limit)),
    retry: retryMode(),
  });
  // Only data crosses the block boundary. The page's next() stays here.
  return { items, hasMore };
}
