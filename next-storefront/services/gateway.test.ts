import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AddToCartDocument,
  CartDocument,
} from "@/graphql/generated/graphql";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

const { client, visitorRequest } = await import("./gateway");

describe("visitorRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends a change as a mutation", async () => {
    const mutate = vi.spyOn(client.graphql, "mutate").mockResolvedValue({});
    const query = vi.spyOn(client.graphql, "query");
    const line = { recordId: "p1", quantity: 1 };
    const headers = { "x-cart-session": "cart-1" };

    await visitorRequest(AddToCartDocument, line, { headers });

    expect(mutate).toHaveBeenCalledWith(AddToCartDocument, line, { headers });
    expect(query).not.toHaveBeenCalled();
  });

  it("reads with the retry mode of the deployment", async () => {
    vi.stubEnv("CMSSY_RETRY_MODE", "build");
    const query = vi.spyOn(client.graphql, "query").mockResolvedValue({});
    const headers = { authorization: "Bearer member-token" };

    await visitorRequest(CartDocument, {}, { headers });

    expect(query).toHaveBeenCalledWith(
      CartDocument,
      {},
      { headers, retry: "build" },
    );
  });
});
