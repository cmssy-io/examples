import type { CmssySiteConfig } from "@cmssy/core";
import type { SiteLocales } from "@/lib/locale-path";
import { retryMode } from "@/lib/retry-mode";
import { client } from "@/services/gateway";

// Fetched once per server instance: the workspace settings are the single
// source of truth for languages and branding, and they change rarely.
let cached: Promise<CmssySiteConfig | null> | undefined;

export function fetchSiteConfig(): Promise<CmssySiteConfig | null> {
  // A failed fetch is NOT cached. Caching it would pin the whole process to
  // the fallback locale after one bad request, and nothing would recover it.
  cached ??= client.site.settings({ retry: retryMode() }).catch(() => {
    cached = undefined;
    return null;
  });
  return cached;
}

/** Never hardcode the locale set - a new language must not need a deploy. */
export async function resolveSiteLocales(): Promise<SiteLocales> {
  const config = await fetchSiteConfig();
  const defaultLocale = config?.defaultLanguage || "en";
  const enabled = config?.enabledLanguages ?? [];
  return {
    defaultLocale,
    locales: enabled.length > 0 ? enabled : [defaultLocale],
  };
}
