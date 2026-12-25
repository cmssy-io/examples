import { afterEach, describe, expect, it, vi } from "vitest";
import { CLIENT_IP_HEADER_NAME } from "@cmssy/core";

vi.mock("../../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

async function fresh() {
  vi.resetModules();
  return import("./orders");
}

function wire(workspaceId: string | null, answer: () => unknown) {
  const sent: Headers[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { query } = JSON.parse(String(init.body));
    if (query.includes("siteConfig")) {
      const siteConfig = workspaceId
        ? { workspaceId, defaultLanguage: "en" }
        : null;
      return Response.json({ data: { public: { siteConfig } } });
    }
    sent.push(new Headers(init.headers));
    return Response.json(answer());
  });
  return sent;
}

describe("fetchOrderByToken", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("returns the order and names the visitor", async () => {
    vi.stubEnv("CMSSY_API_TOKEN", "server-token");
    const order = { id: "o1" };
    const sent = wire("w1", () => ({
      data: { public: { order: { byToken: order } } },
    }));
    const { fetchOrderByToken } = await fresh();

    expect(await fetchOrderByToken("o1", "token", "203.0.113.7")).toEqual(
      order,
    );
    expect(sent[0].get(CLIENT_IP_HEADER_NAME)).toBe("203.0.113.7");
  });

  it("answers null when the API knows no such order", async () => {
    wire("w1", () => ({
      errors: [
        { message: "Order not found", extensions: { code: "NOT_FOUND" } },
      ],
    }));
    const { fetchOrderByToken } = await fresh();

    expect(await fetchOrderByToken("o1", "token", null)).toBeNull();
  });

  it("fails when it is the workspace that is missing, not the order", async () => {
    wire(null, () => ({ data: {} }));
    const { fetchOrderByToken } = await fresh();

    await expect(fetchOrderByToken("o1", "token", null)).rejects.toMatchObject(
      { code: "NOT_FOUND", message: expect.stringContaining("workspace") },
    );
  });
});
