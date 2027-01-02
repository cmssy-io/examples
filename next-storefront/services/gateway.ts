import {
  createClient,
  type CmssyTypedDocument,
  type ScopedVariables,
} from "@cmssy/core";
import type { TypedDocumentString } from "@/graphql/generated/graphql";
import { retryMode } from "@/lib/cmssy/retry-mode";
import { cmssy } from "@/cmssy.config";
import type { ShopModels } from "@/lib/catalog-models";

export const client = createClient<ShopModels>(cmssy);

export interface VisitorContext {
  headers: Record<string, string>;
  channel?: string | null;
}

const DECLARES_CHANNEL = /\$channel\b/;

export function isMutation<Result, Variables>(
  document: TypedDocumentString<Result, Variables>,
): boolean {
  return /^\s*mutation\b/.test(String(document));
}

export function publicRequest<Result, Variables>(
  document: CmssyTypedDocument<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result> {
  return client.graphql.query(document, variables, {
    retry: retryMode(),
  });
}

export function visitorRequest<Result, Variables>(
  document: TypedDocumentString<Result, Variables>,
  variables: ScopedVariables<Variables>,
  { headers, channel }: VisitorContext,
): Promise<Result> {
  const scoped: ScopedVariables<Variables> =
    channel && DECLARES_CHANNEL.test(String(document))
      ? { ...variables, channel }
      : variables;
  return isMutation(document)
    ? client.graphql.mutate(document, scoped, { headers })
    : client.graphql.query(document, scoped, {
        headers,
        retry: retryMode(),
      });
}
