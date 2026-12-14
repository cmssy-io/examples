import { afterEach, expect, it, vi } from "vitest";
import { listPublicPages } from "./pages";

vi.mock("../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

it("keeps the slug Astro can load when published paths differ only in slashes", async () => {
  const items = ["/team/", "/", "/team", "/a//b", "/a/b", "/only/", "/contact"].map((slug, order) => ({
    id: String(order),
    slug,
    order,
    updatedAt: null,
    publishedAt: "2026-12-01",
  }));
  vi.stubGlobal("fetch", async () => Response.json({
    data: { public: { page: { listPage: { items, hasMore: false, nextCursor: null } } } },
  }));

  const pages = await listPublicPages();
  expect(pages.map(({ slug }) => slug)).toEqual(["/", "/team", "/a/b", "/contact"]);
});
