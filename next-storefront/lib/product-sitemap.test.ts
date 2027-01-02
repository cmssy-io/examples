import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { snapshotScope } from "./product-snapshot.mjs";
import { productSnapshot } from "./product-sitemap";
import robots from "@/app/robots";
import sitemap, { generateSitemaps } from "@/app/product-sitemaps/sitemap";
import siteMap from "@/app/sitemap";

const { file, live } = vi.hoisted(() => ({ file: vi.fn(), live: vi.fn() }));
vi.mock("node:fs/promises", () => ({ readFile: file }));
vi.mock("@/lib/catalog", () => ({
  loadCategories: async () => [],
  loadBrands: async () => [],
  loadProductPaths: live,
}));
vi.mock("@/services/site", () => ({
  resolveSiteLocales: async () => ({
    defaultLocale: "pl",
    locales: ["pl", "en", "de"],
  }),
  fetchSiteConfig: async () => null,
}));
vi.mock("@/services/pages", () => ({
  listPublicPages: async () => [
    { id: "page", slug: "/", publishedAt: "2026-01-01" },
  ],
}));

const origin = "https://shop.example";
const ids = Array.from({ length: 20001 }, (_, index) =>
  index.toString(16).padStart(24, "0"),
);

beforeEach(() => {
  vi.stubEnv("CMSSY_ORG_SLUG", "org");
  vi.stubEnv("CMSSY_WORKSPACE_SLUG", "shop");
  vi.stubEnv("NEXT_PUBLIC_CMSSY_STARTER_MODEL", "products-2");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  vi.stubEnv("CMSSY_PRODUCT_SITEMAP", "build");
  file.mockResolvedValue(
    JSON.stringify({
      scope: snapshotScope(),
      ids,
      site: { defaultLocale: "pl", locales: ["pl", "en", "de"] },
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it("advertises every product in every language once across bounded maps", async () => {
  const links = (await robots()).sitemap;
  if (!Array.isArray(links)) throw new Error("Missing product maps");
  expect(links[0]).toBe(origin + "/sitemap.xml");
  expect((await siteMap()).map((item) => item.url)).toEqual([
    origin + "/",
    origin + "/en",
    origin + "/de",
    origin + "/c/all",
    origin + "/en/c/all",
    origin + "/de/c/all",
  ]);
  expect(
    (await generateSitemaps()).map(
      ({ id }) => origin + "/sitemap-products-" + id + ".xml",
    ),
  ).toEqual(links.slice(1));
  const urls = [];
  for (const link of links.slice(1)) {
    const key = link.match(/\/sitemap-products-(\d+)\.xml$/)?.[1];
    if (!key) throw new Error(link);
    const entries = await sitemap({ id: Promise.resolve(key) });
    expect(entries.length).toBeLessThanOrEqual(4000);
    const broken = entries.find((entry, index) => {
      const first = index - (index % 3);
      const links = entry.alternates?.languages;
      return (
        links?.pl !== entries[first].url ||
        links?.en !== entries[first + 1].url ||
        links?.de !== entries[first + 2].url ||
        links?.["x-default"] !== entries[first].url
      );
    });
    expect(broken).toBeUndefined();
    urls.push(...entries.map((entry) => entry.url));
  }
  expect(urls).toEqual(
    ids.flatMap((id) =>
      ["", "/en", "/de"].map((prefix) => origin + prefix + "/catalog/" + id),
    ),
  );
  expect(live).not.toHaveBeenCalled();
});

it("keeps the built boundaries even if the live language list changes", async () => {
  file.mockResolvedValue(
    JSON.stringify({
      scope: snapshotScope(),
      ids,
      site: { defaultLocale: "pl", locales: ["pl"] },
    }),
  );
  expect((await robots()).sitemap).toHaveLength(7);
  expect(await generateSitemaps()).toHaveLength(6);
  expect(await sitemap({ id: Promise.resolve("5") })).toEqual([
    { url: origin + "/catalog/" + ids.at(-1) },
  ]);
});

it.each([
  "CMSSY_ORG_SLUG",
  "CMSSY_WORKSPACE_SLUG",
  "NEXT_PUBLIC_CMSSY_STARTER_MODEL",
  "CMSSY_API_URL",
])("refuses a snapshot after changing %s", async (key) => {
  vi.stubEnv(
    key,
    key === "CMSSY_API_URL" ? "https://qa.example/graphql" : "products-3",
  );
  await expect(productSnapshot()).rejects.toThrow("Rebuild");
});

it("keeps live products in the original sitemap when disabled", async () => {
  vi.stubEnv("CMSSY_PRODUCT_SITEMAP", "");
  live.mockResolvedValue(["/catalog/parts/bolt"]);
  expect((await robots()).sitemap).toBe(origin + "/sitemap.xml");
  expect((await siteMap()).map((e) => e.url)).toContain(
    origin + "/en/catalog/parts/bolt",
  );
  expect(file).not.toHaveBeenCalled();
});
