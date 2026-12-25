import {
  createClient,
  type CmssyTypedDocument,
  type ScopedVariables,
} from "@cmssy/core";
import type { TypedDocumentString } from "@/graphql/generated/graphql";
import { retryMode } from "@/lib/cmssy/retry-mode";
import { cmssy } from "@/cmssy.config";
import type { Models } from "@/graphql/models";

export const client = createClient<Models>(cmssy);

export interface VisitorContext {
  headers: Record<string, string>;
  channel?: string | null;
}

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
  const scoped = channel ? client.with({ channel }) : client;
  return isMutation(document)
    ? scoped.graphql.mutate(document, variables, { headers })
    : scoped.graphql.query(document, variables, {
        headers,
        retry: retryMode(),
      });
}
