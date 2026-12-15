"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useShopCopy,
  useShopCurrency,
  useMoney,
  useShopLocale,
  useLocalePath,
} from "./locale-ui";
import { fill } from "@/lib/shop-copy";
import {
  categoryPath,
  channelPrice,
  clearListingFilters,
  filterListing,
  listingQuery,
  schedulePriceRefresh,
  toggle,
  updateListing,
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
  pageSize,
  priceNotice,
  nextChangeAt,
  serverTime,
}: {
  products: ListingProduct[];
  categories: CategoryOption[];
  categorySlug: string;
  categoryName?: string;
  brandSlug?: string;
  pageSize: number;
  priceNotice: string | null;
  nextChangeAt: string | null;
  serverTime: number;
}) {
  const router = useRouter();
  const refreshed = useRef<string | null>(null);
  useEffect(() => {
    if (!nextChangeAt) return;
    // A repeat of the same expired deadline must not trigger a refresh loop.
    if (
      refreshed.current === nextChangeAt &&
      Date.parse(nextChangeAt) <= serverTime
    )
      return;
    return schedulePriceRefresh(nextChangeAt, serverTime, () => {
      refreshed.current = nextChangeAt;
      router.refresh();
    });
  }, [nextChangeAt, serverTime, router]);

  const params = useSearchParams();
  const pathname = usePathname();
  const copy = useShopCopy();
  const path = useLocalePath();
  const { locale } = useShopLocale();
  const currency = useShopCurrency();
  const priced = products.find(
    (item) => item.pricing?.kind === "priced",
  )?.pricing;
  const shown = priced?.kind === "priced" ? priced.currency : currency;
  const money = useMoney(shown);
  const factor = shown
    ? 10 **
      (new Intl.NumberFormat(locale, {
        style: "currency",
        currency: shown,
      }).resolvedOptions().maximumFractionDigits ?? 2)
    : 100;
  const listing = filterListing(products, params, factor);
  const { matches, q, brands, stocks, min, max, sort, priceVisible } = listing;
  const count = matches.length;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(
    pages,
    Math.max(1, Math.trunc(Number(params.get("page"))) || 1),
  );
  const pageItems = matches.slice((page - 1) * pageSize, page * pageSize);
  const list = params.get("view") === "list";
  const stockNames = {
    in: copy.inStock,
    low: copy.lowStock,
    out: copy.backorder,
  };
  const names = new Map(
    products.flatMap(({ brand }) =>
      brand ? [[brand.slug, brand.name] as const] : [],
    ),
  );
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
          products={products}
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
            <button
              type="button"
              className={bar.clear}
              onClick={reset}
              aria-label={copy.clearAllFilters}
            >
              <span>{copy.clearAllFilters}</span>
              <span>{copy.reset}</span>
            </button>
          </div>
        )}
      </div>

      {priceNotice && channelPrice(pageItems) && (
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
          {pageItems.map((product, index) => (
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
