import {
  createClient,
  type CmssyTypedDocument,
  type ScopedVariables,
} from "@cmssy/core";
import { cmssy } from "../../cmssy.config";
import { retryMode } from "../lib/cmssy/retry-mode";
import type { Models } from "../graphql/models";

export const client = createClient<Models>(cmssy);

export function publicRequest<Result, Variables>(
  document: CmssyTypedDocument<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result> {
  return client.graphql.query(document, variables, {
    retry: retryMode(),
  });
}
