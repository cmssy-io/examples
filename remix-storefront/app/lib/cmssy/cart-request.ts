import type { CmssyTypedDocument, ScopedVariables } from "@cmssy/core";
import { client } from "../../services/gateway";
import { retryMode } from "./retry-mode";
import { visitorHeaders } from "./visitor-headers";

export interface ShopAuth {
  cartToken: string;
  visitorAddress: string | null;
}

function isMutation(document: { toString(): string }): boolean {
  return /^\s*mutation\b/.test(String(document));
}

export function cartRequest<Result, Variables>(
  auth: ShopAuth,
  document: CmssyTypedDocument<Result, Variables>,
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
