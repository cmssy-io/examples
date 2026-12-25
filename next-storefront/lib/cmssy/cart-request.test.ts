import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { API_TOKEN_HEADER_NAME, CLIENT_IP_HEADER_NAME } from "@cmssy/core";
import {
  AddToCartDocument,
  CartDocument,
  ProductBySkuDocument,
} from "@/graphql/generated/graphql";
import { CART_COOKIE } from "@/lib/cmssy/session-crypto";

const jar = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get: (name: string) =>
      values.has(name) ? { value: values.get(name) } : undefined,
    set: vi.fn((name: string, value: string) => {
      values.set(name, value);
    }),
  };
});

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));
vi.mock("next/headers", () => ({
  cookies: async () => jar,
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
vi.mock("@/lib/cmssy/member-token", () => ({ memberAccessToken: vi.fn() }));
vi.mock("@/services/channel", () => ({ activeChannelKey: vi.fn() }));

const { memberAccessToken } = await import("@/lib/cmssy/member-token");
const { activeChannelKey } = await import("@/services/channel");
const { cartRequest } = await import("./cart-request");

interface Sent {
  variables: Record<string, unknown>;
  headers: Headers;
}

function wire(): Sent[] {
  const sent: Sent[] = [];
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

const line = { recordId: "p1", quantity: 2 };

describe("cartRequest", () => {
  beforeEach(() => {
    jar.values.clear();
    jar.set.mockClear();
    vi.mocked(memberAccessToken).mockResolvedValue(undefined);
    vi.mocked(activeChannelKey).mockResolvedValue(null);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reads the cart with the visitor's cart session and mints none", async () => {
    jar.values.set(CART_COOKIE, "cart-1");
    const sent = wire();

    await cartRequest(CartDocument, {});

    expect(sent[0].headers.get("x-cart-session")).toBe("cart-1");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("does not start a cart session for a visitor who only looks", async () => {
    wire();

    await cartRequest(CartDocument, {});

    expect(jar.set).not.toHaveBeenCalled();
  });

  it("starts a cart session on the first change and sends it", async () => {
    const sent = wire();

    await cartRequest(AddToCartDocument, line);

    const minted = jar.values.get(CART_COOKIE);
    expect(minted).toBeTruthy();
    expect(sent[0].headers.get("x-cart-session")).toBe(minted);
  });

  it("sends a signed-in member's token and a guest's none", async () => {
    const sent = wire();

    await cartRequest(CartDocument, {});
    vi.mocked(memberAccessToken).mockResolvedValue("member-token");
    await cartRequest(CartDocument, {});

    expect(sent[0].headers.get("authorization")).toBeNull();
    expect(sent[1].headers.get("authorization")).toBe("Bearer member-token");
  });

  it("names the shopper's address on a read and on a change", async () => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
    const sent = wire();

    await cartRequest(CartDocument, {});
    await cartRequest(AddToCartDocument, line);

    expect(
      sent.map((request) => request.headers.get(CLIENT_IP_HEADER_NAME)),
    ).toEqual(["203.0.113.7", "203.0.113.7"]);
    expect(
      sent.map((request) => request.headers.get(API_TOKEN_HEADER_NAME)),
    ).toEqual(["server-token", "server-token"]);
  });

  it("fills the workspace and the visitor's channel the caller never passes", async () => {
    vi.mocked(activeChannelKey).mockResolvedValue("b2b");
    const sent = wire();

    await cartRequest(AddToCartDocument, line);

    expect(sent[0].variables).toEqual({
      ...line,
      workspaceId: "w1",
      channel: "b2b",
    });
  });

  it("sends the visitor's channel with a cart read", async () => {
    vi.mocked(activeChannelKey).mockResolvedValue("b2b");
    const sent = wire();

    await cartRequest(CartDocument, {});

    expect(sent[0].variables).toEqual({ workspaceId: "w1", channel: "b2b" });
  });

  it("sends the channel only to a document that declares it", async () => {
    vi.mocked(activeChannelKey).mockResolvedValue("b2b");
    const sent = wire();

    await cartRequest(ProductBySkuDocument, {
      modelSlug: "product",
      sku: "BRG-1",
      locale: "en",
    });

    expect(sent[0].variables).not.toHaveProperty("channel");
  });

  it("sends no channel for a visitor outside any channel", async () => {
    const sent = wire();

    await cartRequest(AddToCartDocument, line);

    expect(sent[0].variables).toEqual({ ...line, workspaceId: "w1" });
  });
});
