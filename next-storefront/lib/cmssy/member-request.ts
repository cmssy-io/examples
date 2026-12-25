import type { CmssyTypedDocument, ScopedVariables } from "@cmssy/core";
import { memberAccessToken } from "@/lib/cmssy/member-token";
import { visitorHeaders } from "@/lib/cmssy/visitor-headers";
import { visitorRequest } from "@/services/gateway";

export async function memberRequest<Result, Variables>(
  document: CmssyTypedDocument<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result | null> {
  const accessToken = await memberAccessToken();
  if (!accessToken) return null;
  return visitorRequest(document, variables, {
    headers: {
      ...(await visitorHeaders()),
      authorization: `Bearer ${accessToken}`,
    },
  });
}
