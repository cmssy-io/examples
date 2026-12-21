import { CmssyBlocks } from "@cmssy/react";
import { data as withStatus } from "react-router";
import { blocks } from "../cmssy/blocks";
import { CmssyEditor } from "../cmssy/editor";
import { Region } from "../cmssy/region";
import { site } from "../cmssy/site.server";
import { CartDrawer } from "../components/shop/cart-drawer";
import { ShopNotFound } from "../components/shop/shop-error";
import { shopLocale } from "../lib/locale";
import { localizedText } from "../lib/localized";
import { fetchPageMeta } from "../services/seo";
import { loadShopChrome } from "../shop/chrome";
import type { Route } from "./+types/page";

export const headers = site.headers;

export async function loader(args: Route.LoaderArgs) {
  const route = await site.loader(args).catch((error: unknown) => {
    if (error instanceof Response && error.status === 404) return null;
    throw error;
  });
  if (!route) {
    // Keep the storefront navigation and the real HTTP 404 together.
    const { locale } = await shopLocale(args.request);
    const { header, footer, ...chrome } = await loadShopChrome(locale);
    return withStatus(
      {
        ...chrome,
        layoutData: { header, footer },
        page: null,
        meta: null,
        edit: undefined,
      },
      { status: 404 },
    );
  }

  return {
    ...route,
    meta: route.page?.slug ? await fetchPageMeta(route.page.slug) : null,
  };
}

export function meta({ loaderData: data }: Route.MetaArgs) {
  if (!data) return [];
  const title =
    localizedText(data.meta?.seoTitle, data) ||
    localizedText(data.meta?.displayName, data);
  const description = localizedText(data.meta?.seoDescription, data);

  return [
    ...(title ? [{ title }] : []),
    ...(description ? [{ name: "description", content: description }] : []),
  ];
}

export default function CmssyPage({ loaderData }: Route.ComponentProps) {
  const { page, locale, defaultLocale, enabledLocales, layouts, layoutData } =
    loaderData;

  if (loaderData.edit) {
    return <CmssyEditor route={loaderData} />;
  }

  const region = (name: "header" | "footer") => (
    <Region
      groups={layouts}
      region={name}
      locale={locale}
      defaultLocale={defaultLocale}
      enabledLocales={enabledLocales}
      blockData={layoutData[name].data}
      blockContent={layoutData[name].content}
    />
  );
  return (
    <div className="shop-scope">
      {region("header")}
      <main className="shop-main">
        {page ? (
          <CmssyBlocks
            blocks={blocks}
            page={page}
            locale={locale}
            defaultLocale={defaultLocale}
            enabledLocales={enabledLocales}
            blockData={loaderData.blockData}
            blockContent={loaderData.blockContent}
            pageContext={loaderData.pageContext}
            forms={loaderData.forms}
            isPreview={loaderData.isPreview}
          />
        ) : (
          <ShopNotFound />
        )}
      </main>
      {region("footer")}
      <CartDrawer />
    </div>
  );
}
