import type { CmssyTypedDocument, ScopedVariables } from "@cmssy/core";
import { visitorHeaders } from "@/lib/cmssy/visitor-headers";
import { visitorRequest } from "@/services/gateway";

export async function authRequest<Result, Variables>(
  document: CmssyTypedDocument<Result, Variables>,
  variables: ScopedVariables<Variables>,
  incoming?: Headers,
): Promise<Result> {
  return visitorRequest(document, variables, {
    headers: await visitorHeaders(incoming),
  });
}
