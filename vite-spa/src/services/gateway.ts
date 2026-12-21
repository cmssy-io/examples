import { createClient } from "@cmssy/core";
import { cmssy } from "../cmssy.config";
import type { CatalogModels } from "./catalog-models";

export const client = createClient<CatalogModels>(cmssy);

export function publicQuery<T>(
  document: string,
  variables: Record<string, unknown>,
): Promise<T> {
  return client.graphql.query<T>(document, variables);
}

export const PAGE_META_QUERY = `query PublicPageMeta($workspaceSlug: String!, $slug: String!) {
  public {
    page {
      get(workspaceSlug: $workspaceSlug, slug: $slug) {
        seoTitle
        seoDescription
        displayName
      }
    }
  }
}`;
