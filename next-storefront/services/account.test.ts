import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
  MEMBER_MODEL_SLUG: "shopmember",
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/cmssy/member-token", () => ({
  memberAccessToken: async () => "member-token",
}));

const account = await import("./account");

const answered = {
  account: { profile: { id: "profile" } },
  siteMember: {
    updateProfile: { id: "updateProfile" },
    changePassword: { message: "changePassword" },
    requestLoginChange: { message: "requestLoginChange" },
    confirmLoginChange: { message: "confirmLoginChange" },
    verifyEmail: { message: "verifyEmail" },
    forgotPassword: { message: "forgotPassword" },
    resetPassword: { message: "resetPassword" },
    deleteAccount: { message: "deleteAccount" },
  },
};

function wire() {
  const sent: {
    query: string;
    variables: Record<string, unknown>;
    headers: Headers;
  }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("siteConfig")) {
      return Response.json({
        data: {
          public: { siteConfig: { workspaceId: "w1", defaultLanguage: "en" } },
        },
      });
    }
    sent.push({ query, variables, headers: new Headers(init.headers) });
    return Response.json({ data: answered });
  });
  return sent;
}

function operation(query: string): string {
  return query.trim().split("(")[0];
}

const asMember = "Bearer member-token";

describe("account requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      "getMyProfile",
      () => account.getMyProfile(),
      "query MyProfile",
      { workspaceId: "w1" },
      asMember,
      { id: "profile" },
    ],
    [
      "updateMyProfile",
      () => account.updateMyProfile({ phone: "+48 600 100 200" }),
      "mutation MemberUpdateProfile",
      { fields: { phone: "+48 600 100 200" } },
      asMember,
      { id: "updateProfile" },
    ],
    [
      "changeMyPassword",
      () => account.changeMyPassword("old-secret", "new-secret"),
      "mutation MemberChangePassword",
      { currentPassword: "old-secret", newPassword: "new-secret" },
      asMember,
      { message: "changePassword" },
    ],
    [
      "requestLoginChange",
      () => account.requestLoginChange("ada@example.com", "old-secret"),
      "mutation MemberRequestLoginChange",
      { newLogin: "ada@example.com", currentPassword: "old-secret" },
      asMember,
      { message: "requestLoginChange" },
    ],
    [
      "confirmLoginChange",
      () => account.confirmLoginChange("change-token"),
      "mutation MemberConfirmLoginChange",
      { token: "change-token" },
      null,
      { message: "confirmLoginChange" },
    ],
    [
      "verifyEmail",
      () => account.verifyEmail("verify-token"),
      "mutation SiteMemberVerifyEmail",
      { token: "verify-token" },
      null,
      { message: "verifyEmail" },
    ],
    [
      "forgotPassword",
      () => account.forgotPassword("ada@example.com"),
      "mutation SiteMemberForgotPassword",
      { modelSlug: "shopmember", identity: "ada@example.com" },
      null,
      { message: "forgotPassword" },
    ],
    [
      "resetPassword",
      () => account.resetPassword("reset-token", "new-secret"),
      "mutation SiteMemberResetPassword",
      { token: "reset-token", newPassword: "new-secret" },
      null,
      { message: "resetPassword" },
    ],
    [
      "deleteMyAccount",
      () => account.deleteMyAccount("old-secret"),
      "mutation MemberDeleteAccount",
      { currentPassword: "old-secret" },
      asMember,
      { message: "deleteAccount" },
    ],
  ])(
    "%s sends its document and its input as the right visitor, and returns the answer",
    async (_name, send, document, variables, authorization, answer) => {
      const sent = wire();

      expect(await send()).toEqual(answer);
      expect(sent).toHaveLength(1);
      expect(operation(sent[0].query)).toBe(document);
      expect(sent[0].variables).toEqual(variables);
      expect(sent[0].headers.get("authorization")).toBe(authorization);
    },
  );
});
