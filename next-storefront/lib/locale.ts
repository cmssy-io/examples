import { headers } from "next/headers";
import { CMSSY_LOCALE_HEADER, type ShopLocale } from "./locale-path";
import { copyFor, type ShopCopy } from "./shop-copy";
import { resolveSiteLocales } from "@/services/site";

export { localePath, type ShopLocale } from "./locale-path";

export async function shopLocale(): Promise<ShopLocale> {
  const { defaultLocale, locales } = await resolveSiteLocales();
  const fromHeader = (await headers()).get(CMSSY_LOCALE_HEADER);
  return {
    locale: fromHeader || defaultLocale,
    defaultLocale,
    locales,
  };
}

export async function actionCopy(): Promise<ShopCopy> {
  const locale = (await headers()).get(CMSSY_LOCALE_HEADER);
  if (locale) return copyFor(locale);
  try {
    return copyFor((await resolveSiteLocales()).defaultLocale);
  } catch (error) {
    console.error(error);
    return copyFor();
  }
}
