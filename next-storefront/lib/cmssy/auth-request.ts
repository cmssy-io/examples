import type { ScopedVariables } from "@cmssy/core";
import type { TypedDocumentString } from "@/graphql/generated/graphql";
import { visitorHeaders } from "@/lib/cmssy/visitor-headers";
import { visitorRequest } from "@/services/gateway";

export async function authRequest<Result, Variables>(
  document: TypedDocumentString<Result, Variables>,
  variables: ScopedVariables<Variables>,
  incoming?: Headers,
): Promise<Result> {
  return visitorRequest(document, variables, {
    headers: await visitorHeaders(incoming),
  });
}
