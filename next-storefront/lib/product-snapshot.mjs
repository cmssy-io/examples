import { createHash } from "node:crypto";
import { starterSku } from "./starter-sku.mjs";

export function snapshotScope() {
  const org = process.env.CMSSY_ORG_SLUG;
  const workspace = process.env.CMSSY_WORKSPACE_SLUG;
  const model = process.env.NEXT_PUBLIC_CMSSY_STARTER_MODEL;
  if (
    !org ||
    !workspace ||
    !model ||
    !/^products(?:-(?:[2-9]|10))?$/.test(model)
  ) {
    throw new Error(
      "A product sitemap snapshot needs an org, workspace and product starter",
    );
  }
  return {
    org,
    workspace,
    model,
    api: createHash("sha256")
      .update(process.env.CMSSY_API_URL ?? "")
      .digest("hex"),
  };
}

/** @param {(after: string | null) => Promise<{items:{id:string, data:unknown}[], total:number, hasMore:boolean, nextCursor:string | null}>} read */
export async function collectProductIds(read) {
  const seen = new Set();
  const ids = [];
  let after = null;
  let total;
  for (;;) {
    const page = await read(after);
    total ??= page.total;
    if (page.total !== total || !Number.isSafeInteger(total)) {
      throw new Error("Catalogue changed during sitemap generation");
    }
    for (const { id, data } of page.items) {
      if (
        typeof id !== "string" ||
        !/^[a-f0-9]{24}$/.test(id) ||
        seen.has(id) ||
        seen.size >= total
      ) {
        throw new Error("Invalid or repeated product in sitemap");
      }
      seen.add(id);
      if (starterSku(data)) ids.push(id);
    }
    if (!page.hasMore) break;
    if (!page.nextCursor || !page.items.length || seen.size >= total) {
      throw new Error("Missing sitemap continuation");
    }
    after = page.nextCursor;
  }
  if (seen.size !== total) throw new Error("Incomplete catalogue sitemap");
  return ids;
}
