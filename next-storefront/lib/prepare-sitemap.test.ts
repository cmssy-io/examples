import { expect, it, vi } from "vitest";

const { writeFile, rename } = vi.hoisted(() => ({
  writeFile: vi.fn(),
  rename: vi.fn(),
}));
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  mkdir: vi.fn(),
  writeFile,
  rename,
}));
vi.mock("@next/env", () => ({ default: { loadEnvConfig: vi.fn() } }));

it("builds a public starter snapshot with bounded SDK reads and the exact cursor", async () => {
  vi.stubEnv("CMSSY_ORG_SLUG", "org");
  vi.stubEnv("CMSSY_WORKSPACE_SLUG", "shop");
  vi.stubEnv("NEXT_PUBLIC_CMSSY_STARTER_MODEL", "products");
  vi.stubEnv("CMSSY_PRODUCT_SITEMAP", "build");
  vi.stubEnv("CMSSY_API_URL", "https://api.example/graphql");
  const ids = ["a".repeat(24), "b".repeat(24)];
  const reads: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(String(url)).toBe("https://api.example/public/org/shop/graphql");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const { query, variables } = JSON.parse(String(init.body));
    const reply = (data: unknown) => Response.json({ data: { public: data } });
    if (query.includes("PublicSiteConfig")) {
      return reply({
        siteConfig: { defaultLanguage: "pl", enabledLanguages: ["pl", "en"] },
      });
    }
    expect(query).toContain("after: $after");
    expect(query).toMatch(/items\s*\{\s*id\s+data\s*\}/);
    expect(query).not.toContain("previewSecret");
    reads.push(variables);
    const first = reads.length === 1;
    return reply({
      model: {
        records: {
          items: first
            ? [
                { id: ids[0], data: { sku: "A" } },
                { id: "c".repeat(24), data: { sku: "   " } },
                { id: "d".repeat(24), data: {} },
              ]
            : [{ id: ids[1], data: { sku: "B" } }],
          total: 4,
          hasMore: first,
          nextCursor: first ? "cursor" : null,
        },
      },
    });
  });
  try {
    await import("../prepare-sitemap.mjs");
    expect(reads).toEqual([
      { model: "products", after: null },
      { model: "products", after: "cursor" },
    ]);
    expect(JSON.parse(writeFile.mock.calls[0][1])).toMatchObject({
      ids,
      site: { defaultLocale: "pl", locales: ["pl", "en"] },
    });
    expect(rename).toHaveBeenCalledWith(
      writeFile.mock.calls[0][0],
      "build/product-sitemap.json",
    );
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
