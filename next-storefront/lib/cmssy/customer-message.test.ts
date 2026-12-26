import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { expect, it, vi } from "vitest";
import { copyFor } from "../shop-copy";
import { customerMessage, SignedOutError } from "./api-refusal";
import { AddressError } from "./shipping-address";

const copy = copyFor("pl");
const fallback = copy.cartActionFailed;

function refusal(code?: string) {
  return new CmssyGraphqlError("cmssy: request error - Sold out", [
    { message: "Sold out.", extensions: { code } },
    { message: "Choose another size.", extensions: { code } },
  ]);
}

const cases: [string, Error, string][] = [
  [
    "throttled",
    new CmssyError(
      "RATE_LIMITED",
      "cmssy: refused",
      refusal("TOO_MANY_REQUESTS"),
    ),
    copy.tooManyAttempts,
  ],
  [
    "refused",
    new CmssyError(
      "BAD_USER_INPUT",
      "cmssy: refused",
      refusal("BAD_USER_INPUT"),
    ),
    "Sold out. Choose another size.",
  ],
  ["missing code", refusal(), fallback],
  ["unknown", new Error("cmssy: unexpected"), fallback],
  ["address", new AddressError(["city"]), copy.addressIncomplete],
  ["signed out", new SignedOutError(), copy.signedOut],
];

for (const code of [
  "UNAVAILABLE",
  "TIMEOUT",
  "NETWORK_ERROR",
  "HTTP_ERROR",
  "INVALID_RESPONSE",
  "MAINTENANCE",
]) {
  cases.push([
    code,
    new CmssyError(code, "cmssy: failed", refusal(code)),
    copy.shopNotAnswering,
  ]);
}

for (const code of [
  "INTERNAL_SERVER_ERROR",
  "GRAPHQL_VALIDATION_FAILED",
  "GRAPHQL_PARSE_FAILED",
]) {
  cases.push([
    code,
    new CmssyError(code, "cmssy: failed", refusal(code)),
    fallback,
  ]);
}

it.each(cases)("customer message for %s", (_, error, expected) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const message = customerMessage(error, copy, fallback);
    expect(message).not.toContain("cmssy:");
    expect(message).toBe(expected);
    if (expected === fallback) expect(log).toHaveBeenCalledWith(error);
  } finally {
    log.mockRestore();
  }
});
