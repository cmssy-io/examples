import { cmssy } from "../../cmssy.config";
import {
  ProductRolesDocument,
  PublicSiteConfigDocument,
  ShopSettingsDocument,
} from "../graphql/generated/graphql";
import type { SiteLocales } from "../lib/locale-path";
import type { LocalizedValue } from "../lib/localized";
import type { OrderField } from "../graphql/types";
import { shippingCountries } from "../lib/shipping-countries";
import { ttlCache } from "../lib/ttl-cache";
import { publicRequest } from "./gateway";

export interface SiteConfig {
  siteName: LocalizedValue | null;
  defaultLanguage: string | null;
  enabledLanguages: string[] | null;
  notFoundPageId: string | null;
  branding: { ogImageUrl: string | null } | null;
}

const siteConfigCache = ttlCache<SiteConfig | null>(60_000);

export function fetchSiteConfig(): Promise<SiteConfig | null> {
  return siteConfigCache("site-config", loadSiteConfig);
}

async function loadSiteConfig(): Promise<SiteConfig | null> {
  const data = await publicRequest(PublicSiteConfigDocument, {
    workspaceSlug: cmssy.workspaceSlug,
  });
  const config = data.public?.siteConfig ?? null;
  if (!config) return null;
  return {
    siteName: (config.siteName as LocalizedValue | null) ?? null,
    defaultLanguage: config.defaultLanguage,
    enabledLanguages: config.enabledLanguages,
    notFoundPageId: config.notFoundPageId,
    branding: config.branding,
  };
}

// Settings → Languages in the workspace is the only source of these. Nothing
// about languages belongs in cmssy.config.ts, and a `?? "en"` written anywhere
// else would be a second answer to the same question.
export async function resolveSiteLocales(): Promise<SiteLocales> {
  const config = await fetchSiteConfig();
  const defaultLocale = config?.defaultLanguage || "en";
  const enabled = config?.enabledLanguages ?? [];
  return {
    defaultLocale,
    locales: enabled.length > 0 ? enabled : [defaultLocale],
  };
}

export interface SiteTaxRates {
  defaultTaxRateId: string | null;
  rates: Map<string, number>;
}

export interface ShopSettings {
  tax: SiteTaxRates | null;
  lowStockThreshold: number | null;
  orderFields: OrderField[];
  shippingCountries: string[] | null;
  currency: string | null;
}

const shopSettingsCache = ttlCache<ShopSettings>(60_000);

export function fetchShopSettings(): Promise<ShopSettings> {
  return shopSettingsCache("shop-settings", loadShopSettings);
}

async function loadShopSettings(): Promise<ShopSettings> {
  const data = await publicRequest(ShopSettingsDocument, {
    workspaceSlug: cmssy.workspaceSlug,
  });
  const config = data.public?.siteConfig;
  if (!config) {
    return {
      tax: null,
      lowStockThreshold: null,
      orderFields: [],
      shippingCountries: null,
      currency: null,
    };
  }
  const cart = config.publicCart ?? null;
  return {
    tax: cart
      ? {
          defaultTaxRateId: cart.defaultTaxRateId ?? null,
          rates: new Map(cart.taxRates.map((rate) => [rate.id, rate.rate])),
        }
      : null,
    lowStockThreshold: config.lowStockThreshold,
    orderFields: cart?.orderFields ?? [],
    shippingCountries: cart ? shippingCountries(cart.shippingMethods) : null,
    currency: cart?.defaultCurrency ?? null,
  };
}

export interface ProductRoles {
  taxRate: string;
}

let cachedRoles: Promise<Map<string, ProductRoles>> | undefined;

export function fetchProductRoles(
  modelSlug: string,
): Promise<ProductRoles | null> {
  cachedRoles ??= loadProductRoles().catch((error: unknown) => {
    cachedRoles = undefined;
    throw error;
  });
  return cachedRoles.then((roles) => roles.get(modelSlug) ?? null);
}

async function loadProductRoles(): Promise<Map<string, ProductRoles>> {
  const data = await publicRequest(ProductRolesDocument, {});
  const definitions = data?.public?.model?.definitions ?? [];
  return new Map(
    definitions.flatMap((definition) =>
      definition.productRoles
        ? [[definition.slug, { taxRate: definition.productRoles.taxRate }]]
        : [],
    ),
  );
}
