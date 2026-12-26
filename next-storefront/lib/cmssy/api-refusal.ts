import { CmssyGraphqlError, isCmssyError } from "@cmssy/core";
import type { ShopCopy } from "../shop-copy";
import { AddressError } from "./shipping-address";

export class SignedOutError extends Error {}

export function apiRefusal(error: unknown): CmssyGraphqlError | null {
  const cause = isCmssyError(error) ? error.cause : error;
  return cause instanceof CmssyGraphqlError ? cause : null;
}

const technicalCodes = new Set([
  "INTERNAL_SERVER_ERROR",
  "GRAPHQL_VALIDATION_FAILED",
  "GRAPHQL_PARSE_FAILED",
]);

export function customerMessage(
  error: unknown,
  copy: ShopCopy,
  fallback: string,
): string {
  if (isCmssyError(error)) {
    switch (error.code) {
      case "RATE_LIMITED":
        return copy.tooManyAttempts;
      case "UNAVAILABLE":
      case "TIMEOUT":
      case "NETWORK_ERROR":
      case "HTTP_ERROR":
      case "INVALID_RESPONSE":
      case "MAINTENANCE":
        return copy.shopNotAnswering;
    }
  }

  const refusal = apiRefusal(error);
  if (
    refusal?.code &&
    !refusal.errors.some(({ extensions }) =>
      technicalCodes.has(String(extensions?.code)),
    )
  ) {
    const message = refusal.errors
      .map((entry) => entry.message)
      .join(" ")
      .trim();
    if (message && !message.includes("cmssy:")) return message;
  }
  if (error instanceof AddressError) return copy.addressIncomplete;
  if (error instanceof SignedOutError) return copy.signedOut;

  console.error(error);
  return fallback;
}
