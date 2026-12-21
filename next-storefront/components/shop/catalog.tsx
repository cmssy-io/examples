"use client";

import Link from "next/link";
import { startTransition, useOptimistic } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  usePriceRefresh,
  useShopCopy,
  useMoney,
  useLocalePath,
} from "./locale-ui";
import { fill } from "@/lib/shop-copy";
import {
  categoryPath,
  channelPrice,
  clearListingFilters,
  listingQuery,
  listingFilters,
  navigateListing,
  type UpdateListing,
  type ListingSummary,
  toggle,
  type ListingProduct,
} from "@/lib/listing";
import {
  ArrowIcon,
  ChevronIcon,
  CloseIcon,
  GridIcon,
  ListIcon,
} from "./ui/icons";
import { ProductCard } from "./product-card";
import { CatalogFilters, type CategoryOption } from "./catalog-filters";
import styles from "./catalog.module.css";
import bar from "./catalog-filters.module.css";

export function Catalog({
  products,
  categories,
  categorySlug,
  categoryName,
  brandSlug,
  summary,
  priceNotice,
  nextChangeAt,
  serverTime,
}: {
  products: ListingProduct[];
  categories: CategoryOption[];
  categorySlug: string;
  categoryName?: string;
  brandSlug?: string;
  summary: ListingSummary;
  priceNotice: string | null;
  nextChangeAt: string | null;
  serverTime: number;
}) {
  const router = useRouter();
  usePriceRefresh(nextChangeAt, serverTime);
  const current = useSearchParams();
  const [query, setQuery] = useOptimistic(current.toString());
  const params = new URLSearchParams(query);
  const updateListing: UpdateListing = (patch, replace) => {
    const next = listingQuery(query, patch);
    if (next === query) return;
    startTransition(() => {
      setQuery(next);
      navigateListing(router, next, replace);
    });
  };
  const pathname = usePathname();
  const copy = useShopCopy();
  const path = useLocalePath();
  const { names, total: count, pages, page, currency: shown, factor } = summary;
  const money = useMoney(shown);
  const listing = {
    ...summary,
    ...listingFilters(params, factor, summary.priceVisible),
  };
  if (!summary.brandsAvailable) listing.brands = [];
  const { q, brands, stocks, min, max, sort, priceVisible } = listing;
  const list = params.get("view") === "list";
  const stockNames = {
    in: copy.inStock,
    low: copy.lowStock,
    out: copy.backorder,
  };
  const categoryHref = (slug: string) =>
    path(
      categoryPath(slug, brandSlug ? null : categorySlug, params.toString()),
    );
  const reset = () => {
    if (categorySlug !== "all") router.push(categoryHref("all"));
    else updateListing(clearListingFilters);
  };
  const chips = [
    ...(categorySlug !== "all"
      ? [{ id: "category", label: categoryName ?? categorySlug, remove: reset }]
      : []),
    ...(q
      ? [{ id: "q", label: `“${q}”`, remove: () => updateListing({ q: "" }) }]
      : []),
    ...brands.map((brand) => ({
      id: "brand-" + brand,
      label: names.get(brand) ?? brand,
      remove: () => updateListing({ brand: toggle(brands, brand) }),
    })),
    ...stocks.map((state) => ({
      id: "stock-" + state,
      label: stockNames[state],
      remove: () => updateListing({ stock: toggle(stocks, state) }),
    })),
    ...(min !== null || max !== null
      ? [
          {
            id: "price",
            label:
              min !== null && max !== null
                ? `${money(min)} - ${money(max)}`
                : min !== null
                  ? `≥ ${money(min)}`
                  : `≤ ${money(max!)}`,
            remove: () => updateListing({ min: "", max: "" }),
          },
        ]
      : []),
  ];

  const sortNames: Record<string, string> = {
    title: copy.sortName,
    price: copy.sortPriceAsc,
    "-price": copy.sortPriceDesc,
  };
  function pageLink(number: number, label: string) {
    if (number < 1 || number > pages) {
      return (
        <button type="button" disabled aria-label={label}>
          <ArrowIcon />
        </button>
      );
    }
    const patch = { page: number === 1 ? "" : String(number) };
    const query = listingQuery(params.toString(), patch);
    return (
      <Link
        href={query ? `${pathname}?${query}` : pathname}
        aria-label={label}
        prefetch={false}
        onNavigate={(event) => {
          event.preventDefault();
          updateListing(patch);
        }}
      >
        <ArrowIcon />
      </Link>
    );
  }

  return (
    <>
      <div id="listing-start" className={bar.start} />
      <div className={bar.toolbar}>
        <CatalogFilters
          categories={categories}
          categorySlug={brandSlug ? null : categorySlug}
          categoryHref={categoryHref}
          updateListing={updateListing}
          listing={listing}
          brands={brandSlug ? new Map() : names}
          stockNames={stockNames}
          factor={factor}
          currency={shown}
          reset={reset}
        >
          <span role="status" className={bar.count}>
            {fill(
              count === 1 ? copy.productsCountOne : copy.productsCountMany,
              { count },
            )}
          </span>
          {priceVisible && (
            <label className={bar.sort}>
              <span>{copy.sort}</span> <b>{sortNames[sort]}</b>
              <ChevronIcon />
              <select
                aria-label={copy.sort}
                value={sort}
                onChange={(event) =>
                  updateListing({ sort: event.target.value })
                }
              >
                {Object.entries(sortNames).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={bar.views}>
            <button
              type="button"
              aria-label={copy.gridView}
              title={copy.gridView}
              aria-pressed={!list}
              onClick={() => updateListing({ view: "" }, true)}
            >
              <GridIcon />
            </button>
            <button
              type="button"
              aria-label={copy.listView}
              title={copy.listView}
              aria-pressed={list}
              onClick={() => updateListing({ view: "list" }, true)}
            >
              <ListIcon />
            </button>
          </div>
        </CatalogFilters>

        {!!chips.length && (
          <div
            className={bar.chips}
            role="group"
            aria-label={copy.activeFilters}
          >
            {chips.map(({ id, label, remove }) => (
              <button
                key={id}
                type="button"
                onClick={remove}
                aria-label={`${copy.removeFilter} - ${label}`}
              >
                <span>{label}</span>
                <CloseIcon />
              </button>
            ))}
            <button type="button" className={bar.clear} onClick={reset}>
              <span>{copy.clearAllFilters}</span>
              <span>{copy.reset}</span>
            </button>
          </div>
        )}
      </div>

      {!summary.brandsAvailable && !brandSlug && <p>{copy.brandLimit}</p>}
      {summary.limited && <p>{copy.narrowListing}</p>}
      {priceNotice && channelPrice(products) && (
        <p className={styles.priceChange}>{priceNotice}</p>
      )}
      {!count ? (
        <div className={styles.empty}>
          <h2>{q ? copy.noProductsFound : copy.noProductsMatch}</h2>
          <p className="shop-muted">
            {q ? fill(copy.searchEmptyHint, { term: q }) : copy.noProductsHint}
          </p>
          {chips.length > 0 && (
            <button
              className="shop-btn shop-btn-primary"
              type="button"
              onClick={reset}
            >
              {copy.clearAllFilters}
            </button>
          )}
          {brandSlug && (
            <Link className="shop-btn" href={categoryHref("all")}>
              {copy.allProducts}
            </Link>
          )}
        </div>
      ) : (
        <div className={list ? styles.list : styles.grid}>
          {products.map((product, index) => (
            <ProductCard key={product.id} product={product} eager={index < 4} />
          ))}
        </div>
      )}
      {pages > 1 && (
        <nav className={styles.pager} aria-label={copy.paginationAria}>
          {pageLink(page - 1, copy.previous)}
          <span>{fill(copy.pageOf, { page, last: pages })}</span>
          {pageLink(page + 1, copy.next)}
        </nav>
      )}
    </>
  );
}
