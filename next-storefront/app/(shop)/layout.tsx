import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { draftMode } from "next/headers";

import { CmssyLayoutSlot, isCmssyEditMode } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { blocks } from "@/cmssy/blocks";
import { EditableLayout } from "@/cmssy/editable-layout";
import { getCart } from "@/services/cart";
import { readCartToken } from "@/lib/cmssy/cart-cookie";
import { memberAccessToken } from "@/lib/cmssy/member-token";
import { currentUser } from "@/lib/cmssy/session";
import { shopLocale } from "@/lib/locale";
import { retryMode } from "@/lib/cmssy/retry-mode";
import { CartDrawer } from "@/components/shop/cart-drawer";
import { ChannelBanner } from "@/components/shop/channel-banner";
import { DraftBanner } from "@/components/shop/draft-banner";
import { activeChannel } from "@/services/channel";
import { channelName } from "@/lib/channel";
import { CartUiProvider } from "@/components/shop/cart-ui";
import { CartProvider } from "@/components/shop/cart-provider";
import { UserProvider } from "@/components/shop/user-provider";
import { CurrencyProvider } from "@/components/shop/locale-ui";
import { fetchShopSettings } from "@/services/site";
import { loadAllProducts } from "@/lib/catalog";
import { ProductNamesProvider } from "@/components/shop/product-names";
import "@/styles/shop.css";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-inter",
  display: "swap",
});

const CHROME_PAGE = "/";

export default async function ShopLayout({
  children,
}: {
  children: ReactNode;
}) {
  const [cartToken, accessToken, { channel, gone, probe }] = await Promise.all([
    readCartToken(),
    memberAccessToken(),
    activeChannel(),
  ]);
  const [
    initialCart,
    initialUser,
    { locale, defaultLocale },
    editMode,
    { currency },
    draft,
  ] = await Promise.all([
    cartToken || accessToken ? getCart().catch(() => null) : null,
    currentUser(),
    shopLocale(),
    isCmssyEditMode(),
    fetchShopSettings(),
    draftMode(),
  ]);

  const productNames =
    locale !== defaultLocale && initialCart?.items.length
      ? await localizedProductNames(locale)
      : {};

  // No `path` here - a route-group layout has no params - so the language is
  // resolved from the header the proxy set and passed in. That read, and the
  // edit-mode one, cost this layout nothing: it is dynamic regardless, because
  // it renders the signed-in member and their cart. On a cacheable route they
  // would not be free, which is why the slot no longer does either itself.
  const slot = (region: "header" | "footer") => (
    <CmssyLayoutSlot
      config={cmssy}
      blocks={blocks}
      region={region}
      page={CHROME_PAGE}
      locale={locale}
      editMode={editMode}
      editable={EditableLayout}
      retry={retryMode()}
    />
  );

  return (
    <CurrencyProvider
      currency={(probe?.known ? probe.currency : null) ?? currency}
    >
      <UserProvider initialUser={initialUser}>
        <CartProvider initialCart={initialCart} preview={draft.isEnabled}>
          <ProductNamesProvider names={productNames}>
            <CartUiProvider>
              <div className={`shop-scope ${inter.variable}`}>
                {draft.isEnabled && !editMode ? <DraftBanner /> : null}
                <ChannelBanner
                  channel={
                    channel
                      ? {
                          name: channelName(channel, locale),
                          priceAccess: channel.priceAccess,
                        }
                      : null
                  }
                  gone={gone}
                />
                {slot("header")}
                <main className="shop-main">{children}</main>
                {slot("footer")}
                <CartDrawer />
              </div>
            </CartUiProvider>
          </ProductNamesProvider>
        </CartProvider>
      </UserProvider>
    </CurrencyProvider>
  );
}

async function localizedProductNames(
  locale: string,
): Promise<Record<string, string>> {
  const products = await loadAllProducts(locale).catch(() => []);
  return Object.fromEntries(
    products.map((product) => [product.id, product.title]),
  );
}
