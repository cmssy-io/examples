import { beforeEach, describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { RequestReturnDocument } from "@/graphql/generated/graphql";

const requests = vi.hoisted(() => ({
  authRequest: vi.fn(),
  memberRequest: vi.fn(),
}));

vi.mock("@/lib/cmssy/auth-request", () => ({
  authRequest: requests.authRequest,
}));
vi.mock("@/lib/cmssy/member-request", () => ({
  memberRequest: requests.memberRequest,
}));

const { fetchOrderByToken, requestReturn } = await import("./orders");

const lines = [{ itemId: "i1", quantity: 1, reason: "damaged" as const }];

beforeEach(() => {
  requests.authRequest.mockReset();
  requests.memberRequest.mockReset();
});

describe("fetchOrderByToken", () => {
  it("answers null when the API knows no such order", async () => {
    const refused = new CmssyGraphqlError("Order not found", [
      { message: "Order not found", extensions: { code: "NOT_FOUND" } },
    ]);
    requests.authRequest.mockRejectedValue(
      new CmssyError("NOT_FOUND", refused.message, refused),
    );

    expect(await fetchOrderByToken("o1", "token")).toBeNull();
  });

  it("fails when it is the workspace that is missing, not the order", async () => {
    const missing = new CmssyError("NOT_FOUND", "cmssy: workspace unavailable");
    requests.authRequest.mockRejectedValue(missing);

    await expect(fetchOrderByToken("o1", "token")).rejects.toBe(missing);
  });
});

describe("requestReturn", () => {
  it("asks with the order's token for a guest", async () => {
    await requestReturn({ orderId: "o1", accessToken: "token", lines });

    expect(requests.authRequest).toHaveBeenCalledWith(RequestReturnDocument, {
      orderId: "o1",
      accessToken: "token",
      lines,
      note: null,
    });
    expect(requests.memberRequest).not.toHaveBeenCalled();
  });

  it("asks as the member when the order has no token", async () => {
    requests.memberRequest.mockResolvedValue({});

    await requestReturn({ orderId: "o1", lines, note: "Scratched" });

    expect(requests.memberRequest).toHaveBeenCalledWith(RequestReturnDocument, {
      orderId: "o1",
      accessToken: null,
      lines,
      note: "Scratched",
    });
    expect(requests.authRequest).not.toHaveBeenCalled();
  });

  it("refuses a signed-out visitor without a token", async () => {
    requests.memberRequest.mockResolvedValue(null);

    await expect(requestReturn({ orderId: "o1", lines })).rejects.toThrow(
      "Sign in to return items from this order",
    );
  });
});
