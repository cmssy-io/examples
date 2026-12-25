import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_TOKEN_HEADER_NAME, CLIENT_IP_HEADER_NAME } from "@cmssy/core";
import {
  AddToCartDocument,
  CartDocument,
} from "../../graphql/generated/graphql";

vi.mock("../../../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

const { client } = await import("../../services/gateway");
const { cartRequest } = await import("./cart-request");

const auth = { cartToken: "cart-1", visitorAddress: "203.0.113.7" };
const line = { recordId: "p1", quantity: 2 };

function wire() {
  const sent: { variables: Record<string, unknown>; headers: Headers }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("siteConfig")) {
      return Response.json({
        data: {
          public: { siteConfig: { workspaceId: "w1", defaultLanguage: "en" } },
        },
      });
    }
    sent.push({ variables, headers: new Headers(init.headers) });
    return Response.json({ data: { cart: { get: null, addItem: null } } });
  });
  return sent;
}

describe("cartRequest", () => {
  beforeEach(() => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends the visitor's cart session and address, and fills the workspace", async () => {
    const sent = wire();

    await cartRequest(auth, AddToCartDocument, line);

    expect(sent[0].headers.get("x-cart-session")).toBe("cart-1");
    expect(sent[0].headers.get(CLIENT_IP_HEADER_NAME)).toBe("203.0.113.7");
    expect(sent[0].headers.get(API_TOKEN_HEADER_NAME)).toBe("server-token");
    expect(sent[0].variables).toEqual({ ...line, workspaceId: "w1" });
  });

  it("reads the cart with the visitor's cart session and address", async () => {
    const sent = wire();

    await cartRequest(auth, CartDocument, {});

    expect(sent[0].headers.get("x-cart-session")).toBe("cart-1");
    expect(sent[0].headers.get(CLIENT_IP_HEADER_NAME)).toBe("203.0.113.7");
    expect(sent[0].headers.get(API_TOKEN_HEADER_NAME)).toBe("server-token");
    expect(sent[0].variables).toEqual({ workspaceId: "w1" });
  });

  it("sends a change as a mutation", async () => {
    const mutate = vi.spyOn(client.graphql, "mutate").mockResolvedValue({});
    const query = vi.spyOn(client.graphql, "query");

    await cartRequest(auth, AddToCartDocument, line);

    expect(mutate).toHaveBeenCalledOnce();
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects when the retry mode is not one, so a caller's catch sees it", async () => {
    vi.stubEnv("CMSSY_RETRY_MODE", "sometimes");
    wire();

    await expect(cartRequest(auth, CartDocument, {})).rejects.toThrow(
      /CMSSY_RETRY_MODE/,
    );
  });

  it("reads with the retry mode of the deployment", async () => {
    vi.stubEnv("CMSSY_RETRY_MODE", "build");
    const query = vi.spyOn(client.graphql, "query").mockResolvedValue({});

    await cartRequest(auth, CartDocument, {});

    expect(query.mock.calls[0]?.[2]).toMatchObject({ retry: "build" });
  });
});
