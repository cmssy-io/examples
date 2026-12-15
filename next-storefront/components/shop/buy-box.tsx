"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/shop/cart-provider";
import { useCartUi } from "./cart-ui";
import type { Product } from "@/lib/catalog";
import { savingsPercent, unitPriceFor } from "@/lib/money";
import { PriceBadge, StockBadge } from "./product-card";
import {
  perUnitLabel,
  showsGrossLine,
  withheldLabel,
} from "@/lib/price-overlay";
import { Button } from "./ui/button";
import { useLocalePath, useMoney, useShopCopy } from "./locale-ui";
import { fill, unitLabel } from "@/lib/shop-copy";
import {
  axisLabel,
  findVariant,
  optionAvailable,
  selectOption,
  selectionsOf,
  variantAxes,
  type VariantSelection,
  variantInStock,
  productOutOfStock,
} from "@/lib/variants";
import styles from "./product-detail.module.css";

export function BuyBox({
  product,
  categorySlug,
  priceChangesOn,
}: {
  product: Product;
  categorySlug?: string | null;
  priceChangesOn?: string | null;
}) {
  const copy = useShopCopy();
  const localePath = useLocalePath();
  const money = useMoney(
    product.pricing?.kind === "priced" ? product.pricing.currency : null,
  );
  const { preview, addToCart, error, signInRequired } = useCart();
  const { announceAdded } = useCartUi();
  const [quantity, setQuantity] = useState(1);
  const [selection, setSelection] = useState<VariantSelection>({});

  const [adding, setAdding] = useState(false);

  const hasVariants = product.variants.length > 0;
  const axes = useMemo(() => variantAxes(product.variants), [product.variants]);
  const variant = hasVariants
    ? findVariant(product.variants, axes, selection)
    : null;
  const needsVariant = hasVariants && !variant;

  const basePrice = variant ? variant.price : product.fromPrice;
  const tiers =
    variant && variant.tiers.length > 0 ? variant.tiers : product.tiers;
  const inventory = variant
    ? variant.inventory
    : hasVariants
      ? null
      : product.available;
  const outOfStock = variant
    ? !variantInStock(variant)
    : productOutOfStock(product);

  const unitPrice = unitPriceFor(basePrice, tiers, quantity);
  const lineTotal = unitPrice * quantity;
  const taxRate = product.taxRate ?? 0;
  const grossUnit = Math.round(unitPrice * (1 + taxRate / 100));

  const activeTier = [...tiers]
    .sort((a, b) => a.minQty - b.minQty)
    .filter((tier) => quantity >= tier.minQty)
    .at(-1);

  const pricing = product.pricing;
  const withheld = pricing?.kind === "withheld" ? pricing : null;
  const shownGross =
    pricing?.kind === "priced" && pricing.displayMode === "gross";

  const blocked = needsVariant || (hasVariants && outOfStock) || !!withheld;

  async function handleAdd() {
    setAdding(true);
    try {
      const added = await addToCart(
        product.id,
        quantity,
        variant ? { variantSelections: selectionsOf(variant) } : undefined,
      );
      if (added) announceAdded(product.id, product.title);
    } finally {
      setAdding(false);
    }
  }

  return (
    <aside className={styles.buyBox}>
      {withheld ? (
        <Link href={localePath("/account")} className={styles.withheld}>
          {withheldLabel(withheld.reason, copy)}
        </Link>
      ) : (
        <div>
          <PriceBadge pricing={pricing} />
          <div className={styles.priceRow}>
            {needsVariant ? (
              <span className={styles.from}>{copy.from}</span>
            ) : null}
            <span className={styles.price}>{money(unitPrice)}</span>
            {activeTier ? (
              <span className={styles.listPrice}>{money(basePrice)}</span>
            ) : null}
          </div>
          <span className={styles.per}>
            {perUnitLabel(pricing, copy)} {unitLabel(product.unit, copy)}
            {activeTier
              ? ` - ${copy.contractDiscount} -${savingsPercent(basePrice, activeTier.price)}%`
              : ""}
          </span>
          {showsGrossLine(pricing) ? (
            <span className={styles.gross}>
              {money(grossUnit)} {fill(copy.inclVat, { rate: taxRate })}
            </span>
          ) : null}
          {priceChangesOn ? (
            <span className={styles.gross}>
              {fill(copy.priceChangesOn, { date: priceChangesOn })}
            </span>
          ) : null}
        </div>
      )}

      {axes.length > 0 ? (
        <div className={styles.options} data-variant-selector>
          {axes.map((axis, index) => (
            <fieldset key={axis.name} className={styles.optionGroup}>
              <legend className="shop-label">
                {axisLabel(copy, axis.name)}
                {selection[axis.name] ? `: ${selection[axis.name]}` : ""}
              </legend>
              <div className={styles.optionValues}>
                {axis.values.map((value) => {
                  const active = selection[axis.name] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={`${styles.option} ${
                        active ? styles.optionActive : ""
                      }`}
                      aria-pressed={active}
                      disabled={
                        !optionAvailable(
                          product.variants,
                          axes,
                          selection,
                          index,
                          value,
                        )
                      }
                      onClick={() =>
                        setSelection((current) =>
                          selectOption(
                            product.variants,
                            axes,
                            current,
                            axis.name,
                            value,
                          ),
                        )
                      }
                    >
                      {value}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          {variant?.sku ? (
            <span className={styles.variantSku}>{variant.sku}</span>
          ) : null}
        </div>
      ) : null}

      {needsVariant || inventory === null ? null : (
        <StockBadge
          inventory={inventory}
          threshold={product.lowStockThreshold}
        />
      )}

      {outOfStock && !hasVariants ? (
        <div className={styles.backorder}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <div>
            <div className={styles.backorderTitle}>{copy.backorderTitle}</div>
            <div>{copy.backorderBody}</div>
          </div>
        </div>
      ) : null}

      {tiers.length > 0 ? (
        <div>
          <h2 className={styles.sectionTitle}>{copy.volumePricing}</h2>
          <table className={styles.tiers}>
            <thead>
              <tr>
                <th scope="col">{copy.quantity}</th>
                <th scope="col">{copy.unitPrice}</th>
                <th scope="col" className={styles.save}>
                  {copy.save}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className={!activeTier ? styles.tierActive : undefined}>
                <td>1 - {tiers[0].minQty - 1}</td>
                <td>{money(basePrice)}</td>
                <td className={styles.save}>-</td>
              </tr>
              {tiers.map((tier, index) => {
                const next = tiers[index + 1];
                const range = next
                  ? `${tier.minQty} - ${next.minQty - 1}`
                  : `${tier.minQty}+`;
                return (
                  <tr
                    key={tier.minQty}
                    className={
                      activeTier?.minQty === tier.minQty
                        ? styles.tierActive
                        : undefined
                    }
                  >
                    <td>{range}</td>
                    <td>{money(tier.price)}</td>
                    <td className={styles.save}>
                      {savingsPercent(basePrice, tier.price)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className={styles.qtyRow}>
        <div className={styles.qty}>
          <label className="shop-label" htmlFor="qty">
            {copy.quantity}
          </label>
          <input
            id="qty"
            className="shop-input"
            type="number"
            min={1}
            max={999}
            value={quantity}
            onChange={(event) =>
              setQuantity(
                Math.min(
                  999,
                  Math.max(1, Math.floor(Number(event.target.value)) || 1),
                ),
              )
            }
          />
        </div>
        <Button
          size="lg"
          className={styles.buy}
          onClick={handleAdd}
          title={preview ? copy.previewReadOnly : undefined}
          disabled={preview || adding || blocked}
        >
          {adding
            ? copy.adding
            : withheld
              ? withheldLabel(withheld.reason, copy)
              : needsVariant
                ? copy.chooseOptions
                : hasVariants && outOfStock
                  ? copy.outOfStock
                  : outOfStock
                    ? copy.backorderNow
                    : fill(copy.addWithTotal, {
                        total: money(lineTotal),
                      })}
        </Button>
      </div>

      {preview ? <p>{copy.previewReadOnly}</p> : null}

      {outOfStock && categorySlug ? (
        <Link
          href={localePath(`/c/${categorySlug}?stock=in`)}
          className={styles.altLink}
        >
          {copy.browseInStockAlternatives}
        </Link>
      ) : null}

      {withheld ? null : (
        <div className={styles.lineTotal}>
          <span>{shownGross ? copy.lineTotalGross : copy.lineTotalNet}</span>
          <span className={styles.lineTotalValue}>{money(lineTotal)}</span>
        </div>
      )}

      {error ? (
        <span className="shop-error">
          {error}
          {signInRequired ? (
            <>
              {" "}
              <Link href={localePath("/account")}>{copy.signIn}</Link>
            </>
          ) : null}
        </span>
      ) : null}

      <div className={styles.meta}>
        {product.packaging ? (
          <span>
            {copy.packaging}: {product.packaging}
          </span>
        ) : null}
        {product.datasheetUrl ? (
          <a href={product.datasheetUrl} target="_blank" rel="noreferrer">
            {copy.datasheet}
          </a>
        ) : null}
      </div>
    </aside>
  );
}
