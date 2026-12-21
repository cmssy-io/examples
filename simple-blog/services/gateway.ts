import { createClient } from "@cmssy/core";
import { retryMode } from "@/lib/retry-mode";
import { cmssy } from "@/cmssy.config";

// One delivery client for the whole app. Public reads need no token: the API
// only ever returns published content there.
export const client = createClient(cmssy);

export function publicQuery<T>(
  document: string,
  variables: Record<string, unknown>,
): Promise<T> {
  return client.graphql.query<T>(document, variables, { retry: retryMode() });
}

export const PAGE_META_QUERY = `query PublicPageMeta($workspaceSlug: String!, $slug: String!) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug) {
        seoTitle
        seoDescription
        seoKeywords
        displayName
      }
    }
  }
}`;
