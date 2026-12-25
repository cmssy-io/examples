import { afterEach, describe, expect, it, vi } from "vitest";
import { API_TOKEN_HEADER_NAME, CLIENT_IP_HEADER_NAME } from "@cmssy/core";
import { MyProfileDocument } from "@/graphql/generated/graphql";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": "203.0.113.7" }),
}));
vi.mock("@/lib/cmssy/member-token", () => ({ memberAccessToken: vi.fn() }));

const { memberAccessToken } = await import("@/lib/cmssy/member-token");
const { memberRequest } = await import("./member-request");

function wire() {
  const sent: { variables: Record<string, unknown>; headers: Headers }[] = [];
  const fetch = vi.fn(async (_url: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("siteConfig")) {
      return Response.json({
        data: {
          public: { siteConfig: { workspaceId: "w1", defaultLanguage: "en" } },
        },
      });
    }
    sent.push({ variables, headers: new Headers(init.headers) });
    return Response.json({ data: { account: { profile: null } } });
  });
  vi.stubGlobal("fetch", fetch);
  return { sent, fetch };
}

describe("memberRequest", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers null for a signed-out visitor and sends nothing", async () => {
    vi.mocked(memberAccessToken).mockResolvedValue(undefined);
    const { fetch } = wire();

    expect(await memberRequest(MyProfileDocument, {})).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the member's token, the visitor's address and the workspace", async () => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
    vi.mocked(memberAccessToken).mockResolvedValue("member-token");
    const { sent } = wire();

    await memberRequest(MyProfileDocument, {});

    expect(sent[0].headers.get("authorization")).toBe("Bearer member-token");
    expect(sent[0].headers.get(CLIENT_IP_HEADER_NAME)).toBe("203.0.113.7");
    expect(sent[0].headers.get(API_TOKEN_HEADER_NAME)).toBe("server-token");
    expect(sent[0].variables).toEqual({ workspaceId: "w1" });
  });
});
