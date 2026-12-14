import { fetchAllCmssyPageSummaries, type CmssyPageSummary } from "@cmssy/core";
import { cmssy } from "../cmssy.config";

export function listPublicPages(): Promise<CmssyPageSummary[]> {
  return fetchAllCmssyPageSummaries(cmssy, { verifyRoutes: true, retry: "interactive" });
}
