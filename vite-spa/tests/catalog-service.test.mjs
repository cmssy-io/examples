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

test("a failed brand lookup leaves the product cache usable and can be retried", async () => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      {
        name: "test-gateway",
        load(id) {
          if (id.endsWith("/src/services/gateway.ts"))
            return "export const client = {}; export const MODEL_RECORDS_QUERY = '';";
        },
      },
    ],
  });
  try {
    const { client } = await server.ssrLoadModule("/src/services/gateway.ts");
    const { loadCatalog } = await server.ssrLoadModule(
      "/src/services/catalog.ts",
    );
    const calls = [];
    let signal;
    client.queryScoped = async (_, { modelSlug }, options) => {
      calls.push(modelSlug);
      if (modelSlug === "product")
        return page({
          id: "p",
          data: { title: "Bearing", sku: "BRG", brand: "b" },
        });
      signal = options.signal;
      if (calls.length === 2) throw new Error("offline");
      return page({ id: "b", data: { name: "SKF" } });
    };
    const locales = { current: "en", default: "en" };
    const partial = await loadCatalog(locales);
    assert.ok(signal instanceof AbortSignal);
    assert.equal(partial.brandsAvailable, false);
    assert.equal(partial.items[0].brand, null);
    const retry = await loadCatalog(locales);
    assert.equal(retry.brandsAvailable, true);
    assert.equal(retry.items[0].brand, "SKF");
    assert.deepEqual(calls, ["product", "brand", "brand"]);
  } finally {
    await server.close();
  }
});
