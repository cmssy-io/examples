import { createClient } from "@cmssy/core";
import { checkCmssyEditMode } from "@cmssy/next/testing";
import { loadEnvFiles } from "./lib/load-env-files.mjs";

loadEnvFiles();

const required = [
  "CMSSY_DRAFT_SECRET",
  "CMSSY_ORG_SLUG",
  "CMSSY_WORKSPACE_SLUG",
];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length > 0) {
  console.error(`smoke:edit cannot run: ${missing.join(", ")} not set`);
  console.error("  set them in .env / .env.local, or export them");
  process.exit(1);
}

const client = createClient({
  org: process.env.CMSSY_ORG_SLUG,
  workspaceSlug: process.env.CMSSY_WORKSPACE_SLUG,
});
const { locales, defaultLocale } = await client.site.locales();
const secondLocale = locales.find((locale) => locale !== defaultLocale);

const result = await checkCmssyEditMode({
  baseUrl: process.env.SMOKE_BASE_URL ?? "http://localhost:3312",
  secret: process.env.CMSSY_DRAFT_SECRET,
  localizedPath: secondLocale ? `/${secondLocale}` : undefined,
  expectLayoutBlocks: true,
});

console.log(result.ok ? "EDITOR OK" : "EDITOR BROKEN");
for (const skip of result.skipped) console.log("  skipped", skip);
for (const f of result.failures) console.log("  -", f);
process.exit(result.ok ? 0 : 1);
