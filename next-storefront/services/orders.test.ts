import { beforeEach, describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { SignedOutError } from "@/lib/cmssy/api-refusal";
import {
  MyOrderDocument,
  MyOrdersDocument,
  PublicOrderDocument,
  RequestReturnDocument,
} from "@/graphql/generated/graphql";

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

const { fetchOrderByToken, getMyOrder, listMyOrders, requestReturn } =
  await import("./orders");

const lines = [{ itemId: "i1", quantity: 1, reason: "damaged" as const }];

beforeEach(() => {
  requests.authRequest.mockReset();
  requests.memberRequest.mockReset();
});

describe("listMyOrders", () => {
  it("asks for the page and the scope it is given and returns that page", async () => {
    const page = { total: 41, hasMore: true, items: [{ id: "o21" }] };
    requests.memberRequest.mockResolvedValue({ account: { orders: page } });

    const listed = await listMyOrders({
      skip: 20,
      limit: 5,
      scope: "COMPANY",
    });

    expect(listed).toEqual(page);
    expect(requests.memberRequest).toHaveBeenCalledWith(MyOrdersDocument, {
      skip: 20,
      limit: 5,
      scope: "COMPANY",
    });
  });
});

describe("getMyOrder", () => {
  it("asks for the order by its id and returns it", async () => {
    const order = { id: "o1", orderNumber: "1001" };
    requests.memberRequest.mockResolvedValue({ account: { order } });

    expect(await getMyOrder("o1")).toEqual(order);
    expect(requests.memberRequest).toHaveBeenCalledWith(MyOrderDocument, {
      id: "o1",
    });
  });
});

describe("fetchOrderByToken", () => {
  it("asks for the order by its id and its token and returns it", async () => {
    const order = { id: "o1", orderNumber: "1001" };
    requests.authRequest.mockResolvedValue({
      public: { order: { byToken: order } },
    });

    expect(await fetchOrderByToken("o1", "token")).toEqual(order);
    expect(requests.authRequest).toHaveBeenCalledWith(PublicOrderDocument, {
      orderId: "o1",
      accessToken: "token",
    });
  });

  it("answers null when the API knows no such order", async () => {
    const refused = new CmssyGraphqlError("Order not found", [
      { message: "Order not found", extensions: { code: "NOT_FOUND" } },
    ]);
    requests.authRequest.mockRejectedValue(
      new CmssyError("NOT_FOUND", refused.message, refused),
    );

    expect(await fetchOrderByToken("o1", "token")).toBeNull();
  });

  it("fails when the API refuses for another reason than a missing order", async () => {
    const refused = new CmssyGraphqlError("Too many requests", [
      {
        message: "Too many requests",
        extensions: { code: "TOO_MANY_REQUESTS" },
      },
    ]);
    const limited = new CmssyError("RATE_LIMITED", refused.message, refused);
    requests.authRequest.mockRejectedValue(limited);

    await expect(fetchOrderByToken("o1", "token")).rejects.toBe(limited);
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
      SignedOutError,
    );
  });
});
