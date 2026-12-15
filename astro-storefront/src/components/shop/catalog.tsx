import { CmssyLink as Link } from "../cmssy-link";
import { useListing } from "./use-listing";
import {
  useShopCopy,
  useShopLocation,
  useMoney,
  useLocalePath,
} from "./locale-ui";
import { fill } from "../../lib/shop-copy";
import {
  categoryPath,
  clearListingFilters,
  filterListing,
  listingQuery,
  listingPage,
  toggle,
  type ListingProduct,
} from "../../lib/listing";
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
  brandsAvailable,
  categories,
  categorySlug,
  category,
  pageSize,
}: {
  products: ListingProduct[];
  brandsAvailable: boolean;
  categories: CategoryOption[];
  categorySlug: string;
  category: { name: string; description: string | null } | null;
  pageSize: number;
}) {
  const { params, updateListing } = useListing();
  const copy = useShopCopy();
  const path = useLocalePath();
  const shown = useShopLocation().currency;
  const money = useMoney();
  const factor = 100;
  const pathname = path("/c/" + encodeURIComponent(categorySlug));
  const listing = filterListing(products, params, factor);
  const { matches, q, brands, stocks, min, max, sort } = listing;
  const heading = category?.name ?? copy.allProducts;
  const partialSearch = !brandsAvailable && listing.hasSearchTerms;
  const brandWarning = !brandsAvailable && (
    <div role="alert">
      <p>{copy.brandUnavailable}</p>
      {partialSearch && !brands.length && <p>{copy.searchWithoutBrands}</p>}
      <button
        className="shop-btn"
        type="button"
        onClick={() => window.location.reload()}
      >
        {copy.retryBrands}
      </button>
      {brands.length > 0 ? (
        <button
          className="shop-btn"
          type="button"
          onClick={() => updateListing({ brand: [] })}
        >
          {copy.reset} - {copy.brand}
        </button>
      ) : partialSearch ? (
        <button
          className="shop-btn"
          type="button"
          onClick={() => updateListing({ q: "" })}
        >
          {copy.clearSearch}
        </button>
      ) : null}
    </div>
  );
  if (!brandsAvailable && brands.length)
    return (
      <>
        <h1>{heading}</h1>
        {brandWarning}
      </>
    );
  const count = matches.length;
  const { page, pages, pageItems } = listingPage(
    matches,
    params.get("page"),
    pageSize,
  );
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
    path(categoryPath(slug, categorySlug, params.toString()));
  const reset = () => {
    if (categorySlug !== "all") window.location.assign(categoryHref("all"));
    else updateListing(clearListingFilters);
  };
  const chips = [
    ...(categorySlug !== "all"
      ? [
          {
            id: "category",
            label: category?.name ?? categorySlug,
            remove: reset,
          },
        ]
      : []),
    ...(q
      ? [{ id: "q", label: `“${q}”`, remove: () => updateListing({ q: "" }) }]
      : []),
    ...brands.map((brand) => ({
      id: "brand-" + brand,
      label: names.get(brand) ?? copy.brand,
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
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.altKey ||
            event.shiftKey ||
            event.button !== 0
          )
            return;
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
      <h1>{heading}</h1>
      {brandWarning}
      {category?.description && (
        <p className="shop-muted">{category.description}</p>
      )}
      <div id="listing-start" className={bar.start} />
      <div className={bar.toolbar}>
        <CatalogFilters
          categories={categories}
          categorySlug={categorySlug}
          categoryHref={categoryHref}
          products={products}
          listing={listing}
          partialSearch={partialSearch}
          brands={names}
          stockNames={stockNames}
          factor={factor}
          currency={shown}
          reset={reset}
        >
          <span role="status" className={bar.count}>
            {(!partialSearch || count > 0) &&
              fill(
                count === 1 ? copy.productsCountOne : copy.productsCountMany,
                { count },
              )}
          </span>

          <label className={bar.sort}>
            <span>{copy.sort}</span> <b>{sortNames[sort]}</b>
            <ChevronIcon />
            <select
              aria-label={copy.sort}
              value={sort}
              onChange={(event) => updateListing({ sort: event.target.value })}
            >
              {Object.entries(sortNames).map(([key, name]) => (
                <option value={key} key={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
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

      {!count && partialSearch ? (
        <p role="status" className={styles.empty}>
          {copy.noNameOrSku}
        </p>
      ) : !count ? (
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
        </div>
      ) : (
        <div className={list ? styles.list : styles.grid}>
          {pageItems.map((product, index) => (
            <ProductCard
              key={product.id}
              product={product}
              quickAdd
              eager={index < 4}
            />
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
