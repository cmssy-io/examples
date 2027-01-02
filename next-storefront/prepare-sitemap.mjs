import { readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createClient, typedOperation } from "@cmssy/core";
import nextEnv from "@next/env";
import { collectProductIds, snapshotScope } from "./lib/product-snapshot.mjs";

nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV === "development");
if (process.env.CMSSY_PRODUCT_SITEMAP === "build") {
  const scope = snapshotScope();
  const client = createClient({
    org: scope.org,
    workspaceSlug: scope.workspace,
  });
  const site = await client.site.locales({
    retry: "build",
    signal: AbortSignal.timeout(240_000),
  });
  const query = typedOperation(
    await readFile(
      new URL("./graphql/query/sitemap-products.graphql", import.meta.url),
      "utf8",
    ),
  );
  const ids = await collectProductIds(async (after) => {
    // Leave room for shoppers sharing the same delivery budget.
    if (after) await delay(250);
    const data = await client.graphql.query(
      query,
      { model: scope.model, after },
      { retry: "build", signal: AbortSignal.timeout(240_000) },
    );
    return data.public.model.records;
  });

  await mkdir("build", { recursive: true });
  const file = "build/product-sitemap.json";
  const temp = `${file}.${process.pid}`;
  await writeFile(temp, JSON.stringify({ scope, ids, site }), { flag: "wx" });
  await rename(temp, file);
  console.log(`Prepared sitemap for ${ids.length} public products`);
}
