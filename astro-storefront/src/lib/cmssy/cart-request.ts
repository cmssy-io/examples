import type { ScopedVariables } from "@cmssy/core";
import type { TypedDocumentString } from "../../graphql/generated/graphql";
import { client } from "../../services/gateway";
import { retryMode } from "./retry-mode";
import { visitorHeaders } from "./visitor-headers";

export interface ShopAuth {
  cartToken: string;
  visitorAddress: string | null;
}

function isMutation<Result, Variables>(
  document: TypedDocumentString<Result, Variables>,
): boolean {
  return /^\s*mutation\b/.test(String(document));
}

export async function cartRequest<Result, Variables>(
  auth: ShopAuth,
  document: TypedDocumentString<Result, Variables>,
  variables: ScopedVariables<Variables>,
): Promise<Result> {
  const headers = {
    ...visitorHeaders(auth.visitorAddress),
    "x-cart-session": auth.cartToken,
  };
  return isMutation(document)
    ? client.graphql.mutate(document, variables, { headers })
    : client.graphql.query(document, variables, {
        headers,
        retry: retryMode(),
      });
}
