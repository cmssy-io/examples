import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

function page(...items) {
  return {
    public: {
      model: { records: { items, total: items.length, hasMore: false } },
    },
  };
}

test("loads one ranked page even for 10k products and retries a failed brand lookup", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "test-gateway",
        load(id) {
          if (id.endsWith("/src/cmssy.config.ts"))
            return "export const cmssy = { org: 'acme', workspaceSlug: 'store' };";
        },
      },
    ],
  });
  try {
    const { loadPosts } = await server.ssrLoadModule("/src/services/posts.ts");
    const { loadCatalog, loadCategories } = await server.ssrLoadModule(
      "/src/services/catalog.ts",
    );
    const calls = [];
    const translations = [];
    let signal;
    let postVars;
    const listings = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      assert.equal(new URL(url).pathname, "/public/acme/store/graphql");
      const { query, variables } = JSON.parse(init.body);
      if (query.includes("siteConfig("))
        return Response.json({
          data: {
            public: {
              siteConfig: { workspaceId: "workspace", defaultLanguage: "en" },
            },
          },
        });
      if (query.includes("byType(")) {
        postVars = variables;
        return Response.json({
          data: {
            public: {
              page: {
                byType: {
                  items: [
                    {
                      id: "post",
                      displayName: { pl: "Wpis", en: "Post" },
                      customFields: [],
                      slug: "post",
                      fullSlug: "blog/post",
                    },
                  ],
                  total: 1,
                  hasMore: false,
                },
              },
            },
          },
        });
      }
      const { modelSlug } = variables;
      assert.equal(variables.workspaceId, "workspace");
      calls.push(modelSlug);
      translations.push(variables.translations);
      if (modelSlug === "category") {
        assert.equal(variables.locale, "pl");
        assert.equal(variables.sort, "sortOrder_asc");
        return Response.json({
          data: page({ id: "parts", data: { name: "Części", slug: "parts" } }),
        });
      }
      if (modelSlug === "product") {
        assert.match(query, /ProductCatalog/);
        listings.push(variables);
        return Response.json({
          data: {
            public: {
              pricing: {
                catalog: {
                  items: [
                    {
                      record: {
                        id: "p",
                        data: { title: "Bearing", sku: "BRG", brand: "b" },
                      },
                      price: null,
                    },
                  ],
                  total: 10000,
                  hasMore: true,
                },
              },
            },
          },
        });
      }
      signal = init.signal;
      assert.equal(variables.sort, "name_asc");
      if (calls.length === 1) throw new Error("offline");
      return Response.json({ data: page({ id: "b", data: { name: "SKF" } }) });
    });
    const locales = { current: "en", default: "en" };
    const partial = await loadCatalog(locales);
    assert.ok(signal instanceof AbortSignal);
    assert.equal(partial.brandsAvailable, false);
    assert.equal(partial.items[0].brand, null);
    const retry = await loadCatalog(locales, {
      search: "SKF",
      categoryIds: ["parts"],
      sort: "price_desc",
      offset: 40,
    });
    assert.equal(retry.total, 10000);
    assert.equal(retry.hasMore, true);
    assert.equal(listings.length, 2);
    assert.deepEqual(
      listings.map(({ limit, offset }) => [limit, offset]),
      [
        [20, 0],
        [20, 40],
      ],
    );
    assert.equal(listings[1].search, "SKF");
    assert.equal(listings[1].sort, "-price");
    assert.deepEqual(listings[1].scopeValues, ["parts"]);
    assert.deepEqual(listings[1].facetLabels, { b: "SKF" });
    assert.equal(retry.brandsAvailable, true);
    assert.equal(retry.items[0].brand, "SKF");
    assert.deepEqual(calls, ["brand", "product", "brand", "product"]);
    const categories = await loadCategories({ current: "pl", default: "en" });
    assert.equal(categories[0].name, "Części");
    assert.deepEqual(translations, [
      "LOCALIZED",
      undefined,
      "LOCALIZED",
      undefined,
      "LOCALIZED",
    ]);
    const broad = await loadCatalog(locales, {
      categoryIds: Array.from({ length: 251 }, (_, i) => String(i)),
    });
    assert.equal(broad.chooseCategory, true);
    assert.equal(listings.length, 2);
    const detail = await loadCatalog(locales, { slug: "bearing" });
    assert.equal(detail.items[0].title, "Bearing");
    assert.equal(listings[2].limit, 1);
    assert.deepEqual(listings[2].filter, { slug: "bearing" });
    const posts = await loadPosts(
      { current: "pl", default: "en" },
      { parentSlug: "blog", limit: 9 },
    );
    assert.equal(posts[0].title, "Wpis");
    assert.equal(
      postVars.locale,
      "pl",
      "The page locale must reach delivery for translated media",
    );
    assert.equal(postVars.parentSlug, "blog");
  } finally {
    await server.close();
  }
});
