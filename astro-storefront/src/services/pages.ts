import { fetchAllCmssyPageSummaries, type CmssyPageSummary } from "@cmssy/core";
import { cmssy } from "../cmssy.config";
import { retryMode } from "../lib/cmssy/retry-mode";

// A broken continuation must fail the read before a partial sitemap can be cached.
export async function listPublicPages(): Promise<CmssyPageSummary[]> {
  const pages = await fetchAllCmssyPageSummaries(cmssy, {
    verifyRoutes: true,
    literalSlugs: true,
    retry: retryMode(),
  });
  // loadCmssyPage drops empty segments before looking up the stored slug.
  // Keep the reachable page even when its slash variant comes first.
  return pages.filter(({ slug }) => slug === "/" + slug.split("/").filter(Boolean).join("/"));
}
