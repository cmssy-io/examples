import { afterEach, expect, it, vi } from "vitest";
import { loadPosts } from "./posts";

vi.mock("../../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

afterEach(() => vi.unstubAllGlobals());

it("requests children in the page locale and returns localized block data", async () => {
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("siteConfig(")) {
      return Response.json({
        data: {
          public: { siteConfig: { workspaceId: "w1", defaultLanguage: "en" } },
        },
      });
    }
    calls.push(variables);
    const items = [
      {
        id: "p",
        slug: "post",
        fullSlug: "blog/post",
        publishedAt: null,
        displayName: { pl: "Tytuł", en: "Title" },
        seoDescription: { pl: "   ", en: "Summary" },
        customFields: [],
      },
    ];
    return Response.json({
      data: {
        public: { page: { byType: { items, hasMore: false, total: 1 } } },
      },
    });
  });
  const result = await loadPosts({
    parentSlug: "blog",
    locale: "pl",
    defaultLocale: "en",
    limit: 9,
  });
  expect(result[0]).toMatchObject({
    title: "Tytuł",
    summary: "Summary",
    fullSlug: "blog/post",
  });
  expect(calls).toEqual([
    expect.objectContaining({
      workspaceId: "w1",
      locale: "pl",
      parentSlug: "blog",
      limit: 9,
    }),
  ]);
});
