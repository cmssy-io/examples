import {
  currencyFractionDigits,
  fromMinorUnits,
  toMinorUnits,
} from "@cmssy/core";
import type { PriceTier } from "../services/catalog";

export function formatMoney(
  minorUnits: number,
  currency: string | null,
  locale: string,
): string {
  if (!currency) {
    return new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(minorUnits / 100);
  }
  const amount = fromMinorUnits(minorUnits, currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(amount)
      ? undefined
      : currencyFractionDigits(currency),
  }).format(amount);
}

export function minorUnitFactor(currency: string | null): number {
  return currency ? 10 ** currencyFractionDigits(currency) : 100;
}

export function catalogueMinorUnits(
  price: number,
  currency: string | null,
): number {
  return currency ? toMinorUnits(price, currency) : Math.round(price * 100);
}

export function unitPriceFor(
  basePrice: number,
  tiers: PriceTier[],
  quantity: number,
): number {
  let price = basePrice;
  for (const tier of [...tiers].sort((a, b) => a.minQty - b.minQty)) {
    if (quantity >= tier.minQty) price = tier.price;
  }
  return price;
}

export function savingsPercent(basePrice: number, tierPrice: number): number {
  if (basePrice <= 0) return 0;
  return Math.round(((basePrice - tierPrice) / basePrice) * 100);
}

export type StockState = "in" | "low" | "out";

export function stockState(
  inventory: number,
  lowThreshold: number | null,
): StockState {
  if (inventory <= 0) return "out";
  if (lowThreshold !== null && inventory <= lowThreshold) return "low";
  return "in";
}
