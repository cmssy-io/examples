import { describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { copyFor } from "@/lib/shop-copy";

const resolveSiteLocales = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ defaultLocale: "en" }),
);
const requestReturn = vi.hoisted(() => vi.fn());

vi.mock("@/services/orders", () => ({ requestReturn }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/services/site", () => ({ resolveSiteLocales }));

const { requestReturnAction } = await import("./orders");

const copy = copyFor("en");
const input = {
  orderId: "o1",
  lines: [{ itemId: "i1", quantity: 1, reason: "damaged" as const }],
};

function refused(message: string, extensions: Record<string, unknown>) {
  return new CmssyError(
    "BAD_USER_INPUT",
    message,
    new CmssyGraphqlError(message, [{ message, extensions }]),
  );
}

describe("requestReturnAction", () => {
  it("tells the customer why the API refused the return", async () => {
    requestReturn.mockRejectedValue(
      refused("Too late", { code: "BAD_USER_INPUT", reason: "RETURN_WINDOW_CLOSED" }),
    );

    expect(await requestReturnAction(input)).toEqual({
      error: copy.returnWindowClosed,
    });
  });

  it("shows the API's own words for a refusal the shop has no copy for", async () => {
    requestReturn.mockRejectedValue(
      refused("Only 1 left to return", { code: "BAD_USER_INPUT" }),
    );

    expect(await requestReturnAction(input)).toEqual({
      error: "Only 1 left to return",
    });
  });

  it("returns copy when the return and site config both fail", async () => {
    resolveSiteLocales.mockRejectedValueOnce(new Error("offline"));
    requestReturn.mockRejectedValue(
      new CmssyError("UNAVAILABLE", "cmssy: request failed with 503"),
    );

    expect(await requestReturnAction(input)).toEqual({
      error: copy.shopNotAnswering,
    });
  });
});
