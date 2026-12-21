import {
  CMSSY_BUYER_PRICES_MAX_ITEMS,
  CMSSY_PUBLIC_PRICES_MAX_ITEMS,
  channelRefusal,
  createCmssyClient,
  getBuyerPrices,
  getPublicPrices,
  type CmssyPriceQueryItem,
  type CmssyPriceWithheldReason,
} from "@cmssy/core";
import { cmssy } from "@/cmssy.config";
import { loadProducts, type Product, type ProductQuery } from "@/lib/catalog";
import { memberAccessToken } from "@/lib/cmssy/member-token";
import { previewSecret } from "@/lib/cmssy/preview-secret";
import { retryMode } from "@/lib/cmssy/retry-mode";
import {
  badgeFor,
  indexRows,
  repriceProduct,
  soldOnChannel,
  type PriceBadge,
  type PriceOverlay,
} from "@/lib/price-overlay";
import { activeChannel } from "@/services/channel";

const client = createCmssyClient(cmssy);

export interface Viewer {
  workspaceId: string;
  accessToken: string | undefined;
  channel: string | null;
  channelCurrency: string | null;
  nextChangeAt: string | null;
}

// Who the prices are for. Null when nobody but the catalogue prices this
// visitor: a guest outside any channel sees the cached catalogue as it is.
async function priceViewer(): Promise<Viewer | null> {
  const [{ channel, probe }, accessToken] = await Promise.all([
    activeChannel(),
    memberAccessToken(),
  ]);
  if (!channel && !accessToken) return null;
  const workspaceId = await client.resolveWorkspaceId({ retry: retryMode() });
  return {
    workspaceId,
    accessToken,
    channel: channel?.key ?? null,
    channelCurrency: probe?.known ? probe.currency : null,
    nextChangeAt: probe?.known ? probe.nextChangeAt : null,
  };
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    out.push(items.slice(index, index + size));
  }
  return out;
}

function withheldBy(error: unknown): CmssyPriceWithheldReason | null {
  const reason = channelRefusal(error)?.reason;
  return reason === "MEMBERS_ONLY" || reason === "COMPANY_MEMBERS_ONLY"
    ? reason
    : null;
}

// A failed price read never breaks the page: the catalogue price stays, and a
// channel that refuses this member reads as withheld. On a channel in another
// currency the catalogue price is in the wrong currency, so a failed read
// prices nothing and the products read as not sold rather than show it.
export async function settleOverlay(
  viewer: Viewer,
  read: () => Promise<PriceOverlay>,
): Promise<PriceOverlay | null> {
  try {
    return await read();
  } catch (error) {
    const withheld = withheldBy(error);
    if (withheld) {
      return {
        rows: new Map(),
        withheld,
        nextChangeAt: viewer.nextChangeAt,
        channelCurrency: viewer.channelCurrency,
      };
    }
    console.error("prices: overlay read failed", error);
    if (!viewer.channelCurrency) return null;
    return {
      rows: new Map(),
      withheld: null,
      nextChangeAt: viewer.nextChangeAt,
      channelCurrency: viewer.channelCurrency,
    };
  }
}

export async function loadPriceOverlay(
  items: readonly CmssyPriceQueryItem[],
  locale?: string,
): Promise<PriceOverlay | null> {
  const viewer = await priceViewer();
  if (!viewer || items.length === 0) return null;
  const { workspaceId, accessToken, channel } = viewer;
  const retry = retryMode();
  const secret = await previewSecret();

  return settleOverlay(viewer, async () => {
    if (accessToken) {
      const pages = await Promise.all(
        chunks(items, CMSSY_BUYER_PRICES_MAX_ITEMS).map((batch) =>
          getBuyerPrices(cmssy, batch, {
            workspaceId,
            accessToken,
            channel,
            previewSecret: secret,
            retry,
          }),
        ),
      );
      return {
        rows: indexRows(pages.flat()),
        withheld: null,
        nextChangeAt: viewer.nextChangeAt,
        channelCurrency: viewer.channelCurrency,
      };
    }
    const pages = await Promise.all(
      chunks(items, CMSSY_PUBLIC_PRICES_MAX_ITEMS).map((batch) =>
        getPublicPrices(cmssy, batch, {
          workspaceId,
          channel: channel ?? undefined,
          locale,
          previewSecret: secret,
          retry,
        }),
      ),
    );
    const rows = pages.flatMap((page) =>
      page.items.flatMap((item) => (item.price ? [item.price] : [])),
    );
    return {
      rows: indexRows(rows),
      withheld: pages.find((page) => page.priceWithheld)?.priceWithheld ?? null,
      nextChangeAt: pages[0]?.nextChangeAt ?? viewer.nextChangeAt,
      channelCurrency: viewer.channelCurrency,
    };
  });
}

function priceItems(product: Product): CmssyPriceQueryItem[] {
  return [
    { recordId: product.id },
    ...product.variants.map((variant) => ({
      recordId: product.id,
      variantKey: variant.id,
    })),
  ];
}

export async function priceProduct(
  product: Product,
  locale?: string,
): Promise<{ product: Product; overlay: PriceOverlay | null; sold: boolean }> {
  const overlay = await loadPriceOverlay(priceItems(product), locale);
  return {
    product: repriceProduct(product, overlay),
    overlay,
    sold: soldOnChannel(product, overlay),
  };
}

export async function loadPricedProducts(query: ProductQuery) {
  const [{ channel, probe }, accessToken] = await Promise.all([
    activeChannel(),
    memberAccessToken(),
  ]);
  const context = {
    channel: channel?.key,
    currency: probe?.known ? probe.currency : null,
  };
  try {
    return await loadProducts(query, { ...context, accessToken });
  } catch (error) {
    // Current catalogues return priceWithheld in-band. For an explicit
    // member refusal, accept only the same channel's withheld public page.
    const refusal = channelRefusal(error);
    if (
      !accessToken ||
      !channel ||
      refusal?.channel !== channel.key ||
      !withheldBy(error)
    )
      throw error;
    const fallback = await loadProducts(query, context);
    if (fallback.priceVisible) throw error;
    return fallback;
  }
}

// The cart prices its own lines; this only names whose list priced each one.
export async function loadCartPriceBadges(
  recordIds: readonly string[],
): Promise<Record<string, PriceBadge>> {
  const overlay = await loadPriceOverlay(
    [...new Set(recordIds)].map((recordId) => ({ recordId })),
  );
  const badges: Record<string, PriceBadge> = {};
  for (const [key, row] of overlay?.rows ?? []) {
    const badge = badgeFor(row.listSource);
    if (badge && !row.variantKey) badges[key] = badge;
  }
  return badges;
}
