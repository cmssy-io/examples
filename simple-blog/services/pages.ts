import { fetchAllCmssyPageSummaries, type CmssyPageSummary } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";
import { retryMode } from "@/lib/retry-mode";

// A broken continuation must fail the read before a partial sitemap can be cached.
export function listPublicPages(): Promise<CmssyPageSummary[]> {
  return fetchAllCmssyPageSummaries(cmssy, { verifyRoutes: true, retry: retryMode() });
}

export async function publishedPaths(): Promise<{ path: string[] }[]> {
  const pages = await listPublicPages();
  return pages
    .filter((page) => page.publishedAt)
    .map((page) => ({ path: page.slug.split("/").filter(Boolean) }));
}
