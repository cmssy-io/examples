"use client";

import Link from "next/link";
import { ProductImage } from "./ui/product-image";
import { useEffect, useRef, useState } from "react";
import type { StockState } from "@/lib/catalog";
import { stockState } from "@/lib/money";
import {
  type filterListing,
  stockStates,
  toggle,
  updateListing,
  type ListingProduct,
} from "@/lib/listing";
import { useShopCopy, useShopLocale } from "./locale-ui";
import { ChevronIcon, CloseIcon, FilterIcon } from "./ui/icons";
import styles from "./catalog-filters.module.css";

export type CategoryOption = {
  name: string;
  slug: string;
  image: string | null;
};
type Listing = ReturnType<typeof filterListing>;

function PriceFilter({
  listing,
  ceiling,
  factor,
  currency,
}: {
  listing: Listing;
  ceiling: number;
  factor: number;
  currency: string | null;
}) {
  const copy = useShopCopy();
  const { min, max, prices } = listing;
  const [draft, setDraft] = useState<{
    field: "min" | "max";
    value: string;
  } | null>(null);
  const from = min ?? 0;
  const to = max ?? ceiling;
  const bins: number[] = Array(30).fill(0);
  for (const price of prices)
    bins[Math.min(29, Math.floor((30 * price) / ceiling))]++;
  const peak = Math.max(1, ...bins);
  const position = (value: number) =>
    (100 * Math.min(value, ceiling)) / ceiling;
  const format = (value: number | null) =>
    value === null ? "" : String(value / factor);

  return (
    <div className={styles.priceFilter}>
      <div className={styles.bins} aria-hidden>
        {bins.map((quantity, i) => (
          <i
            key={i}
            data-selected={
              from <= (ceiling * (i + 1)) / 30 && to >= (ceiling * i) / 30
            }
            style={{
              height: Math.max(3, 100 * Math.sqrt(quantity / peak)) + "%",
            }}
          />
        ))}
      </div>
      <div className={styles.range}>
        <div
          style={{
            left: position(from) + "%",
            right: 100 - position(to) + "%",
          }}
        />
        <input
          type="range"
          min="0"
          max={ceiling}
          step={ceiling > 100 * factor ? factor : 1}
          value={from}
          aria-label={copy.minPrice}
          aria-valuetext={`${format(from)} ${currency ?? ""}`}
          style={{ zIndex: from >= ceiling ? 2 : 0 }}
          onChange={(event) => {
            const value = Math.min(to, event.target.valueAsNumber);
            updateListing({ min: value ? format(value) : "" }, true);
          }}
        />
        <input
          type="range"
          min="0"
          max={ceiling}
          step={ceiling > 100 * factor ? factor : 1}
          value={to}
          style={{ zIndex: 1 }}
          aria-label={copy.maxPrice}
          aria-valuetext={`${format(to)} ${currency ?? ""}`}
          onChange={(event) => {
            const value = Math.max(from, event.target.valueAsNumber);
            updateListing({ max: value >= ceiling ? "" : format(value) }, true);
          }}
        />
      </div>
      <div className={styles.amounts}>
        {(["min", "max"] as const).map((field) => (
          <label key={field}>
            <input
              type="text"
              inputMode="decimal"
              aria-label={field === "min" ? copy.minPrice : copy.maxPrice}
              placeholder={field === "min" ? "0" : format(ceiling)}
              value={
                draft?.field === field ? draft.value : format(listing[field])
              }
              onBlur={() => {
                setDraft(null);
                if (min !== null && max !== null && min > max) {
                  updateListing({ min: format(max), max: format(min) }, true);
                }
              }}
              onChange={(event) => {
                const value = event.target.value;
                if (!/^\d*([.,]\d*)?$/.test(value)) return;
                setDraft({ field, value });
                const normalized = value
                  .replace(",", ".")
                  .replace(/^\./, "0.")
                  .replace(/\.$/, "");
                updateListing({ [field]: normalized }, true);
              }}
            />
            {currency}
          </label>
        ))}
      </div>
    </div>
  );
}

export function CatalogFilters({
  categories,
  categorySlug,
  categoryHref,
  products,
  listing,
  brands,
  stockNames,
  currency,
  factor,
  reset,
}: {
  categories: CategoryOption[];
  categorySlug: string;
  categoryHref: (slug: string) => string;
  products: ListingProduct[];
  listing: Listing;
  brands: Map<string, string>;
  stockNames: Record<StockState, string>;
  currency: string | null;
  factor: number;
  reset: () => void;
}) {
  const copy = useShopCopy();
  const { locale } = useShopLocale();
  const [open, setOpen] = useState<string | null>(null);
  const [brandTerm, setBrandTerm] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const { stocks, stockCounts, brandCounts, min, max, priceVisible } = listing;
  const states = stockStates.filter(
    (state) =>
      stocks.includes(state) ||
      products.some(
        (p) =>
          p.available !== null &&
          stockState(p.available, p.lowStockThreshold) === state,
      ),
  );
  const options = [...brands]
    .filter(([, name]) =>
      name.toLowerCase().includes(brandTerm.trim().toLowerCase()),
    )
    .sort((a, b) => a[1].localeCompare(b[1], locale));
  const ceiling =
    Math.ceil(Math.max(1, ...products.map((p) => p.fromPrice)) / factor) *
    factor;

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!ref.current?.contains(event.target as Node)) setOpen(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        ref.current
          ?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
          ?.focus();
        setOpen(null);
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const groups = [
    {
      key: "category",
      name: copy.category,
      count: 0,
      content: (
        <div className={styles.choices}>
          {[
            { name: copy.allProducts, slug: "all", image: null },
            ...categories,
          ].map((item) => (
            <Link
              key={item.slug}
              href={categoryHref(item.slug)}
              aria-current={item.slug === categorySlug ? "page" : undefined}
              onClick={() => {
                setOpen(null);
                sheet.current?.close();
              }}
            >
              {item.image && (
                <ProductImage src={item.image} code="" sizes="34px" />
              )}
              {item.name}
            </Link>
          ))}
        </div>
      ),
    },
    {
      key: "brand",
      name: copy.brand,
      count: listing.brands.length,
      hidden: !brands.size,
      content: (
        <>
          {brands.size > 6 && (
            <input
              type="search"
              className={`shop-input ${styles.brandSearch}`}
              placeholder={copy.searchBrands}
              aria-label={copy.searchBrands}
              value={brandTerm}
              onChange={(event) => setBrandTerm(event.target.value)}
            />
          )}
          <div className={styles.choices}>
            {!options.length && <p className="shop-muted">{copy.noBrands}</p>}
            {options.map(([slug, name]) => {
              const checked = listing.brands.includes(slug);
              const count = brandCounts.get(slug) ?? 0;
              return (
                <label key={slug}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && !count}
                    onChange={() =>
                      updateListing({ brand: toggle(listing.brands, slug) })
                    }
                  />
                  {name}
                  <span>{count}</span>
                </label>
              );
            })}
          </div>
        </>
      ),
    },
    {
      key: "price",
      name: copy.price,
      count: Number(min !== null || max !== null),
      hidden: !priceVisible,
      content: (
        <PriceFilter
          listing={listing}
          ceiling={ceiling}
          factor={factor}
          currency={currency}
        />
      ),
    },
    {
      key: "stock",
      name: copy.availability,
      count: stocks.length,
      hidden: !states.length,
      content: (
        <div className={styles.choices}>
          {states.map((state) => {
            const checked = stocks.includes(state);
            const count = stockCounts.get(state) ?? 0;
            return (
              <label key={state}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && !count}
                  onChange={() =>
                    updateListing({ stock: toggle(stocks, state) })
                  }
                />
                {stockNames[state]}
                <span>{count}</span>
              </label>
            );
          })}
        </div>
      ),
    },
  ].filter((group) => !group.hidden);
  const active = groups.reduce((sum, group) => sum + group.count, 0);

  return (
    <>
      <div ref={ref} className={styles.filters}>
        {groups.map(({ key, name, count, content }) => (
          <div key={key} className={styles.group}>
            <button
              type="button"
              className={styles.pill}
              data-active={
                count > 0 || (key === "category" && categorySlug !== "all")
              }
              aria-expanded={open === key}
              onClick={(event) => {
                const { bottom } = event.currentTarget.getBoundingClientRect();
                ref.current?.style.setProperty(
                  "--trigger-bottom",
                  `${bottom}px`,
                );
                setBrandTerm("");
                setOpen(open === key ? null : key);
              }}
            >
              {name}
              {count > 0 && <span>{count}</span>}
              <ChevronIcon />
            </button>
            {open === key && (
              <div className={styles.popover} role="group" aria-label={name}>
                {content}
                {key !== "category" && (
                  <button
                    type="button"
                    className={styles.done}
                    onClick={() => setOpen(null)}
                  >
                    {copy.showResults} ({listing.matches.length})
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className={`${styles.pill} ${styles.mobile}`}
        aria-haspopup="dialog"
        data-active={active > 0}
        onClick={() => {
          setBrandTerm("");
          sheet.current?.showModal();
        }}
      >
        <FilterIcon /> {copy.filtersToggle}
        {active > 0 && <span>{active}</span>}
      </button>
      <dialog
        ref={sheet}
        className={styles.sheet}
        aria-label={copy.filtersToggle}
        onClick={(event) => {
          if (event.target === event.currentTarget) sheet.current?.close();
        }}
      >
        <div className={styles.sheetHead}>
          <strong>{copy.filtersToggle}</strong>
          <button
            type="button"
            aria-label={copy.dismiss}
            onClick={() => sheet.current?.close()}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.sheetBody}>
          {groups.map(({ key, name, count, content }) => (
            <details key={key} open={key !== "category"}>
              <summary>
                {name}
                {count > 0 && ` (${count})`} <ChevronIcon />
              </summary>
              {content}
            </details>
          ))}
        </div>
        <div className={styles.sheetFoot}>
          <button
            type="button"
            className={styles.clear}
            onClick={() => {
              reset();
              setBrandTerm("");
            }}
          >
            {copy.reset}
          </button>
          <button
            type="button"
            className="shop-btn shop-btn-primary"
            onClick={() => sheet.current?.close()}
          >
            {copy.showResults} ({listing.matches.length})
          </button>
        </div>
      </dialog>
    </>
  );
}
