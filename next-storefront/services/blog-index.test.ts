import { afterEach, expect, it, vi } from "vitest";
import { loadPosts } from "@/blocks/blog-index/load-posts";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

afterEach(() => vi.unstubAllGlobals());

it("loads localized blog cards and returns only serializable block data", async () => {
  const calls: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    expect(query).not.toContain("PublicSiteConfig");
    expect(variables).not.toHaveProperty("workspaceId");
    calls.push(variables);
    const items = [
      {
        id: "p",
        slug: "post",
        fullSlug: "blog/post",
        displayName: { pl: "Wpis", en: "Post" },
        customFields: [{ fieldKey: "cover_image", value: { alt: "Zdjęcie" } }],
      },
    ];
    return Response.json({
      data: {
        public: {
          siteConfig: { defaultLanguage: "en" },
          page: { byType: { items, hasMore: true, total: 2 } },
        },
      },
    });
  });
  const result = await loadPosts({
    parentSlug: "blog",
    locale: "pl",
    limit: 1,
  });
  expect(structuredClone(result)).toMatchObject({
    items: [
      {
        displayName: "Wpis",
        fields: { cover_image: { alt: "Zdjęcie" } },
      },
    ],
    hasMore: true,
  });
  expect(calls).toEqual([
    {
      offset: 0,
      includeDrafts: false,
      parentSlug: "blog",
      locale: "pl",
      limit: 1,
    },
  ]);
});
