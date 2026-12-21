import type { CmssyLocaleContext } from "@cmssy/core";
import { client } from "./gateway";

export async function resolveSiteLocales(): Promise<
  Omit<CmssyLocaleContext, "current">
> {
  const { defaultLocale, locales } = await client.site.locales();
  return { default: defaultLocale, enabled: locales };
}
