import { fetchAllCmssyPageSummaries, type CmssyPageSummary } from "@cmssy/core";
import { cmssy } from "../cmssy.config";
import { retryMode } from "../lib/cmssy/retry-mode";

// A broken continuation must fail the read before a partial sitemap can be cached.
export function listPublicPages(): Promise<CmssyPageSummary[]> {
  return fetchAllCmssyPageSummaries(cmssy, { verifyRoutes: true, literalSlugs: true, retry: retryMode() });
}
