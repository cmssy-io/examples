import {
  createClient,
  type CmssyTypedDocument,
  type ScopedVariables,
} from "@cmssy/core";
import { retryMode } from "@/lib/cmssy/retry-mode";
import { cmssy } from "@/cmssy.config";
import type { Models } from "@/graphql/models";

export const client = createClient<Models>(cmssy);

export function publicRequest<Result, Variables>(
  document: CmssyTypedDocument<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result> {
  return client.graphql.query(document, variables, {
    retry: retryMode(),
  });
}
