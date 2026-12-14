import { afterEach, describe, expect, it, vi } from "vitest";
import { listPublicPages } from "./pages";

vi.mock("@/cmssy.config", () => ({
  cmssy: { apiUrl: "https://api.test/graphql", org: "acme", workspaceSlug: "shop" },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sitemap page summaries", () => {
  const rows = Array.from({ length: 101 }, (_, index) => ({
    id: String(index),
    slug: "/page-" + index,
    order: index,
    updatedAt: null,
    publishedAt: "2026-12-01",
  }));

  const batch = (items: typeof rows, nextCursor: string | null) =>
    Response.json({
      data: { public: { page: { listPage: { items, nextCursor, hasMore: !!nextCursor } } } },
    });

  it("reads the last page through the same org-scoped delivery endpoint", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(batch(rows.slice(0, 100), "more"))
      .mockResolvedValueOnce(batch(rows.slice(100), null))
      .mockResolvedValueOnce(batch(rows.slice(0, 100), "more"))
      .mockResolvedValueOnce(batch(rows.slice(100), null));
    vi.stubGlobal("fetch", fetch);

    const pages = await listPublicPages();
    expect(pages).toHaveLength(101);
    expect(pages.at(-1)?.slug).toBe("/page-100");
    expect(fetch).toHaveBeenCalledTimes(4);
    const [url, options] = fetch.mock.calls[1];
    expect(url).toBe("https://api.test/public/acme/shop/graphql");
    expect(JSON.parse(options.body)).toMatchObject({
      query: expect.stringContaining("listPage("),
      variables: { after: "more", workspaceSlug: "shop", limit: 100 },
    });
  });

  it("rejects a vanished continuation instead of serving a partial sitemap", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(batch(rows.slice(0, 100), "more"))
      .mockResolvedValueOnce(batch([], null))
      .mockResolvedValueOnce(batch(rows.slice(0, 100), "more"))
      .mockResolvedValueOnce(batch([], null)));
    await expect(listPublicPages()).rejects.toThrow(/empty continuation/i);
  });
});
