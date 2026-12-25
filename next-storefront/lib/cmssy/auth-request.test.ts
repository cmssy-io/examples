import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_IP_HEADER_NAME } from "@cmssy/core";
import { SiteMemberRefreshDocument } from "@/graphql/generated/graphql";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "198.51.100.1" }),
}));

const { authRequest } = await import("./auth-request");

function wire() {
  const sent: { variables: Record<string, unknown>; headers: Headers }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    sent.push({ variables, headers: new Headers(init.headers) });
    return Response.json({ data: { siteMember: { refresh: null } } });
  });
  return sent;
}

describe("authRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("names the visitor from the request it is given, not the ambient one", async () => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
    const sent = wire();

    await authRequest(
      SiteMemberRefreshDocument,
      { refreshToken: "r1" },
      new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }),
    );

    expect(sent[0].headers.get(CLIENT_IP_HEADER_NAME)).toBe("203.0.113.7");
    expect(sent[0].variables).toEqual({ refreshToken: "r1" });
  });

  it("falls back to the ambient request", async () => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
    const sent = wire();

    await authRequest(SiteMemberRefreshDocument, { refreshToken: "r1" });

    expect(sent[0].headers.get(CLIENT_IP_HEADER_NAME)).toBe("198.51.100.1");
  });
});
