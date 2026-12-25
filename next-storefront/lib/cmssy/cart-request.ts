import type { ScopedVariables } from "@cmssy/core";
import type { TypedDocumentString } from "@/graphql/generated/graphql";
import { ensureCartToken, readCartToken } from "@/lib/cmssy/cart-cookie";
import { memberAccessToken } from "@/lib/cmssy/member-token";
import { visitorHeaders } from "@/lib/cmssy/visitor-headers";
import { activeChannelKey } from "@/services/channel";
import { isMutation, visitorRequest } from "@/services/gateway";

export async function cartRequest<Result, Variables>(
  document: TypedDocumentString<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result> {
  const channel = await activeChannelKey();
  const accessToken = await memberAccessToken();
  const cartToken = isMutation(document)
    ? await ensureCartToken()
    : await readCartToken();
  return visitorRequest(document, variables, {
    channel,
    headers: {
      ...(await visitorHeaders()),
      "x-cart-session": cartToken,
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
  });
}
