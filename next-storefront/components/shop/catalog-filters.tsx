"use client";

import Link from "next/link";
import { ProductImage } from "./ui/product-image";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { StockState } from "@/lib/catalog";
import {
  type Listing,
  priceInput,
  stockStates,
  toggle,
  type UpdateListing,
} from "@/lib/listing";
import { useShopCopy, useShopLocale } from "./locale-ui";
import {
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  FilterIcon,
  GridIcon,
  LayersIcon,
  PriceRangeIcon,
  SearchIcon,
  TagIcon,
} from "./ui/icons";
import styles from "./catalog-filters.module.css";

export type CategoryOption = {
  name: string;
  slug: string;
  image: string | null;
};

function PhoneChoices({
  listing,
  updateListing,
  term,
  setTerm,
}: {
  term: string;
  setTerm: (term: string) => void;
  listing: Listing;
  updateListing: UpdateListing;
}) {
  const copy = useShopCopy();
  const inputName = useId();
  const search = term.trim().toLowerCase();
  const matches = [...listing.devices].filter(([, name]) =>
    name.toLowerCase().includes(search),
  );
  return (
    <div className={styles.brands}>
      <label className={styles.brandSearch}>
        <SearchIcon />
        <input
          type="search"
          placeholder={copy.searchPhones}
          aria-label={copy.searchPhones}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
      </label>
      <div
        className={styles.choices}
        role={matches.length ? "radiogroup" : undefined}
        aria-label={matches.length ? copy.phoneModel : undefined}
      >
        {!matches.length && (
          <p className="shop-muted" role="status">
            {copy.noPhones}
          </p>
        )}
        {matches.map(([id, name]) => (
          <label key={id}>
            <input
              type="radio"
              name={inputName}
              checked={listing.compatible === id}
              onChange={() => updateListing({ compatible: id })}
            />
            {name}
          </label>
        ))}
      </div>
    </div>
  );
}

function PriceFilter({
  listing,
  updateListing,
  factor,
  currency,
}: {
  listing: Listing;
  updateListing: UpdateListing;
  factor: number;
  currency: string | null;
}) {
  const copy = useShopCopy();
  const { min, max, bins, ceiling } = listing;
  const [draft, setDraft] = useState<{
    field: "min" | "max";
    value: string;
  } | null>(null);
  const from = min ?? 0;
  const to = max ?? ceiling;
  const peak = Math.max(1, ...bins);
  const position = (value: number) =>
    (100 * Math.min(value, ceiling)) / ceiling;
  const format = (value: number | null) =>
    value === null ? "" : String(value / factor);

  function commitPrice() {
    setDraft(null);
    if (min !== null && max !== null && min > max) {
      updateListing({ min: format(max), max: format(min) }, true);
    }
  }

  return (
    <div className={styles.priceFilter}>
      <div className={styles.chart}>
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
              updateListing(
                { max: value >= ceiling ? "" : format(value) },
                true,
              );
            }}
          />
        </div>
      </div>
      <div className={styles.amounts}>
        {(["min", "max"] as const).map((field) => (
          <label key={field}>
            <span>{field === "min" ? copy.minPrice : copy.maxPrice}</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label={field === "min" ? copy.minPrice : copy.maxPrice}
              placeholder={field === "min" ? "0" : format(ceiling)}
              value={
                draft?.field === field ? draft.value : format(listing[field])
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                if (event.currentTarget.closest("dialog"))
                  event.currentTarget.blur();
                else commitPrice();
              }}
              onBlur={commitPrice}
              onChange={(event) => {
                const next = priceInput(event.target.value);
                if (!next) return;
                setDraft({ field, value: next.value });
                updateListing({ [field]: next.normalized }, true);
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
  updateListing,
  listing,
  brands,
  stockNames,
  currency,
  factor,
  reset,
  children,
}: {
  categories: CategoryOption[];
  categorySlug: string | null;
  categoryHref: (slug: string) => string;
  updateListing: UpdateListing;
  listing: Listing;
  brands: Map<string, string>;
  stockNames: Record<StockState, string>;
  currency: string | null;
  factor: number;
  reset: () => void;
  children: ReactNode;
}) {
  const copy = useShopCopy();
  const { locale } = useShopLocale();
  const [open, setOpen] = useState<string | null>(null);
  const [term, setTerm] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const focusOnOpen = useRef(false);
  const sheet = useRef<HTMLDialogElement>(null);
  const { stocks, stockCounts, brandCounts, min, max, priceVisible } = listing;
  const states = stockStates.filter(
    (state) => stocks.includes(state) || stockCounts.has(state),
  );
  const options = [...brands]
    .filter(([, name]) =>
      name.toLowerCase().includes(term.trim().toLowerCase()),
    )
    .sort(
      ([a, first], [b, second]) =>
        Number(brandCounts.has(b)) - Number(brandCounts.has(a)) ||
        first.localeCompare(second, locale),
    );
  function closePanel() {
    ref.current
      ?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')
      ?.focus();
    setOpen(null);
  }

  useEffect(() => {
    if (!open || open === "sheet") return;
    if (focusOnOpen.current) {
      panel.current
        ?.querySelector<HTMLElement>(
          "input:not(:disabled), a, button:not(:disabled)",
        )
        ?.focus();
    }
    function closeOutside(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(null);
    }
    function onKey(event: KeyboardEvent) {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        ref.current?.contains(event.target as Node)
      )
        closePanel();
    }
    document.addEventListener("click", closeOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", closeOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const availability = (
    <div className={styles.stock} role="group" aria-label={copy.availability}>
      {states.map((state) => {
        const checked = stocks.includes(state);
        const count = stockCounts.get(state) ?? 0;
        return (
          <button
            key={state}
            type="button"
            data-stock={state}
            aria-pressed={checked}
            disabled={!checked && !count}
            onClick={() => updateListing({ stock: toggle(stocks, state) })}
          >
            <span className={styles.indicator} aria-hidden>
              {checked && <CheckIcon />}
            </span>
            {stockNames[state]}
            <span className={styles.quantity}>{count}</span>
          </button>
        );
      })}
    </div>
  );
  const allGroups = [
    {
      key: "category",
      name: copy.category,
      hidden: !categories.length,
      icon: <LayersIcon />,
      count: Number(!!categorySlug && categorySlug !== "all"),
      content: (
        <div className={styles.categories}>
          {[
            { name: copy.allProducts, slug: "all", image: null },
            ...categories,
          ].map((item) => (
            <Link
              key={item.slug}
              href={categoryHref(item.slug)}
              aria-current={item.slug === categorySlug ? "page" : undefined}
              onNavigate={(event) => {
                if (item.slug === categorySlug) event.preventDefault();
                closePanel();
                sheet.current?.close();
              }}
            >
              <span className={styles.categoryThumb}>
                {item.image ? (
                  <ProductImage src={item.image} code="" sizes="42px" />
                ) : (
                  <GridIcon />
                )}
              </span>
              {item.name}
              {item.slug === categorySlug && <CheckIcon />}
            </Link>
          ))}
        </div>
      ),
    },
    {
      key: "compatible",
      name: copy.phoneModel,
      icon: <TagIcon />,
      count: Number(!!listing.compatible),
      hidden: !listing.devices.size && !listing.compatible,
      clear: () => {
        setTerm("");
        updateListing({ compatible: "" });
      },
      content: (
        <PhoneChoices
          listing={listing}
          updateListing={updateListing}
          term={term}
          setTerm={setTerm}
        />
      ),
    },
    {
      key: "brand",
      name: copy.brand,
      icon: <TagIcon />,
      count: listing.brands.length,
      hidden: !brands.size,
      clear: () => {
        setTerm("");
        updateListing({ brand: [] });
      },
      content: (
        <div className={styles.brands}>
          {brands.size > 6 && (
            <label className={styles.brandSearch}>
              <SearchIcon />
              <input
                type="search"
                placeholder={copy.searchBrands}
                aria-label={copy.searchBrands}
                value={term}
                onChange={(event) => setTerm(event.target.value)}
              />
            </label>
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
                  <span className={styles.quantity}>{count}</span>
                </label>
              );
            })}
          </div>
        </div>
      ),
    },
    {
      key: "price",
      name: copy.price,
      icon: <PriceRangeIcon />,
      count: Number(min !== null || max !== null),
      hidden: !priceVisible,
      clear: () => updateListing({ min: "", max: "" }),
      content: (
        <PriceFilter
          listing={listing}
          updateListing={updateListing}
          factor={factor}
          currency={currency}
        />
      ),
    },
  ];
  const groups = allGroups.filter((group) => !group.hidden);
  const selected = groups.find((group) => group.key === open);
  // A brand from a saved URL can still filter results when the picker is hidden.
  const active = allGroups.reduce(
    (sum, group) => sum + group.count,
    stocks.length,
  );
  const sheetGroups = [
    ...groups.slice(0, 1),
    ...(states.length
      ? [
          {
            key: "stock",
            name: copy.availability,
            count: stocks.length,
            content: availability,
          },
        ]
      : []),
    ...groups.slice(1),
  ];

  return (
    <>
      <div ref={ref}>
        <div className={styles.row}>
          <div
            className={styles.filters}
            role="group"
            aria-label={copy.filtersToggle}
          >
            {groups.map(({ key, name, icon, count }) => (
              <button
                key={key}
                type="button"
                className={styles.pill}
                data-active={count > 0}
                aria-expanded={open === key}
                aria-controls={open === key ? panelId : undefined}
                onClick={(event) => {
                  focusOnOpen.current = event.detail === 0;
                  setTerm("");
                  setOpen(open === key ? null : key);
                }}
              >
                {icon}
                {name}
                {key === "brand" && count > 0 && <span>{count}</span>}
                <ChevronIcon />
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`${styles.pill} ${styles.mobile}`}
            aria-haspopup="dialog"
            data-active={active > 0}
            onClick={() => {
              setOpen("sheet");
              setTerm("");
              sheet.current?.showModal();
            }}
          >
            <FilterIcon /> {copy.filtersToggle}
            {active > 0 && <span>{active}</span>}
          </button>
          {states.length > 0 && availability}
          {children}
        </div>
        {selected && (
          <div
            key={selected.key}
            ref={panel}
            id={panelId}
            className={styles.panel}
            role="group"
            aria-label={selected.name}
          >
            {selected.content}
            <div className={styles.actions}>
              {selected.clear && (
                <button
                  type="button"
                  className={styles.clear}
                  aria-label={`${copy.reset} - ${selected.name}`}
                  disabled={!selected.count}
                  onClick={selected.clear}
                >
                  {copy.reset}
                </button>
              )}
              <button
                type="button"
                className={styles.close}
                aria-label={copy.dismiss}
                onClick={closePanel}
              >
                <CloseIcon />
              </button>
            </div>
          </div>
        )}
      </div>
      <dialog
        ref={sheet}
        onClose={() => setOpen(null)}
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
            className={styles.close}
            aria-label={copy.dismiss}
            onClick={() => sheet.current?.close()}
          >
            <CloseIcon />
          </button>
        </div>
        <div className={styles.sheetBody}>
          {open === "sheet" &&
            sheetGroups.map(({ key, name, count, content }) => (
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
            disabled={!active && !listing.q && !term}
            onClick={() => {
              if (categorySlug && categorySlug !== "all")
                sheet.current?.close();
              reset();
              setTerm("");
            }}
          >
            {copy.reset}
          </button>
          <button
            type="button"
            className="shop-btn shop-btn-primary"
            onClick={() => sheet.current?.close()}
          >
            {copy.showResults} ({listing.total})
          </button>
        </div>
      </dialog>
    </>
  );
}
