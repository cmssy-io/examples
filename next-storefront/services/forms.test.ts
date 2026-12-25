import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/cmssy/member-token", () => ({ memberAccessToken: vi.fn() }));

const { memberAccessToken } = await import("@/lib/cmssy/member-token");
const { submitForm } = await import("./forms");

const submitted = { success: true, message: "Thanks", submissionId: "s1" };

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
    return Response.json({ data: { public: { form: { submit: submitted } } } });
  });
  return sent;
}

function operation(query: string): string {
  return query.trim().split("(")[0];
}

describe("submitForm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("submits once as the member when one is signed in", async () => {
    vi.mocked(memberAccessToken).mockResolvedValue("member-token");
    const sent = wire();

    expect(await submitForm("f1", { email: "ada@example.com" }, "")).toEqual(
      submitted,
    );
    expect(sent).toHaveLength(1);
    expect(operation(sent[0].query)).toBe("mutation SubmitForm");
    expect(sent[0].headers.get("authorization")).toBe("Bearer member-token");
    expect(sent[0].variables).toEqual({
      formId: "f1",
      input: { data: { email: "ada@example.com" }, website: null },
    });
  });

  it("submits once for a guest, without a member's token", async () => {
    vi.mocked(memberAccessToken).mockResolvedValue(undefined);
    const sent = wire();

    expect(
      await submitForm("f1", { email: "ada@example.com" }, "spam.example"),
    ).toEqual(submitted);
    expect(sent).toHaveLength(1);
    expect(operation(sent[0].query)).toBe("mutation SubmitForm");
    expect(sent[0].headers.get("authorization")).toBeNull();
    expect(sent[0].variables).toEqual({
      formId: "f1",
      input: { data: { email: "ada@example.com" }, website: "spam.example" },
    });
  });
});
