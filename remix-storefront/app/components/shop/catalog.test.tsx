import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { listingFilters } from "../../lib/listing";
import { minorUnitFactor } from "../../lib/money";
import { Catalog } from "./catalog";
import { PriceFilter } from "./catalog-filters";
import { copyFor } from "../../lib/shop-copy";
import { MemoryRouter } from "react-router";
import { CurrencyProvider } from "./locale-ui";
// Isolate the filter UI from the cart provider and platform actions.
vi.mock("./product-card", () => ({
  ProductCard: ({ product }: { product: { title: string } }) => (
    <h3>{product.title}</h3>
  ),
}));
function renderCatalog(
  brandsAvailable: boolean,
  search = "?brand=skf",
  total = 1,
  currency = "PLN",
) {
  const params = new URLSearchParams(search);
  const filters = listingFilters(params, null, minorUnitFactor(currency));
  const page = Number(params.get("page") ?? 1);

  const grid = (
    <Catalog
      brandsAvailable={brandsAvailable}
      brandLimit={false}
      chooseCategory={false}
      limited={false}
      filters={filters}
      brandOptions={brandsAvailable ? [{ name: "SKF", slug: "skf" }] : []}
      facets={{
        values: { skf: 8 },
        stock: { in: 4 },
        ceiling: 200,
        bins: [0, 1],
      }}
      serverTime={0}
      nextChangeAt={null}
      page={page}
      pages={Math.max(1, Math.ceil(total / 20))}
      total={total}
      categorySlug="all"
      category={null}
      categories={[]}
      products={
        !total
          ? []
          : [
              {
                id: "part",
                slug: "part",
                title: "Test bearing",
                sku: "BRG",
                unit: "pcs",
                fromPrice: 100,
                available: 4,
                lowStockThreshold: 1,
                image: null,
                gallery: [],
                tiers: [],
                hasVariants: false,
                brand: brandsAvailable
                  ? { id: "brand-id", name: "SKF", slug: "skf" }
                  : null,
              },
            ]
      }
    />
  );
  return renderShop(grid, search, currency);
}

function renderShop(grid: ReactNode, search: string, currency: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={["/c/all" + search]}>
      <CurrencyProvider currency={currency}>{grid}</CurrencyProvider>
    </MemoryRouter>,
  );
}
it("offers recovery instead of an empty result when the brand index fails", () => {
  const copy = copyFor("en");
  const failed = renderCatalog(false);
  expect(failed).toContain(copy.brandUnavailable);
  expect(failed).toContain(copy.retryBrands);
  expect(failed).not.toContain(copy.noProductsMatch);
  const recovered = renderCatalog(true);
  expect(recovered).toContain("Test bearing");
  expect(recovered).not.toContain(copy.brandUnavailable);
});

it("keeps a brand-only search recoverable after clearing the brand filter", () => {
  const copy = copyFor("en");
  for (const search of ["?q=SKF&brand=skf", "?q=SKF"]) {
    const failed = renderCatalog(false, search, 0);
    expect(failed).toContain(copy.brandUnavailable);
    expect(failed).toContain(copy.retryBrands);
    expect(failed).not.toContain(copy.noProductsFound);
    expect(failed).not.toContain("0 products");
    expect(renderCatalog(true, search)).toContain("Test bearing");
  }
  expect(renderCatalog(false, "?q=SKF")).toContain(copy.clearSearch);
  expect(renderCatalog(false, "")).toContain("Test bearing");
});
it("still shows SKU matches during an outage and real empty results after recovery", () => {
  const partial = renderCatalog(false, "?q=BRG");
  expect(partial).toContain(copyFor("en").brandUnavailable);
  expect(partial).toContain(copyFor("en").searchWithoutBrands);
  expect(partial).toContain("Test bearing");
  expect(renderCatalog(true, "?q=missing", 0)).toContain(
    copyFor("en").noProductsFound,
  );
});

it("keeps price controls mounted when an intermediate maximum hides all SKU matches", () => {
  const copy = copyFor("en");
  const limited = renderCatalog(false, "?q=BRG&max=0.1", 0);
  expect(limited).toContain(copy.noNameOrSku);
  expect(limited).toContain(">" + copy.price + "<");
  expect(limited).toContain(copy.filtersToggle);
  expect(renderCatalog(false, "?q=-&max=0.1", 0)).not.toContain(
    copy.noNameOrSku,
  );
  expect(limited).toContain(copy.clearSearch);
  expect(limited).not.toContain(copy.noProductsFound);
  expect(limited).not.toContain(copy.showResults + " (0)");
  expect(limited).not.toContain("Test bearing");
  expect(renderCatalog(false, "?q=BRG&max=1")).toContain("Test bearing");
});

it("renders server rows and navigation without slicing a second time", () => {
  const html = renderCatalog(true, "?brand=skf&page=2", 41);
  expect(html).toContain("Test bearing");
  expect(html).toContain("41 products");
  expect(html).toContain('href="/c/all?brand=skf&amp;page=3"');
  expect(html).toContain('href="/c/all?brand=skf"');
});

it("shows a yen price filter as the shopper typed it", () => {
  const search = "?min=500&max=1000";
  expect(renderCatalog(true, search, 1, "JPY")).toContain("¥500 - ¥1,000");
  const html = renderShop(
    <PriceFilter
      listing={{
        ...listingFilters(new URLSearchParams(search), null, 1),
        values: null,
        stock: {},
        ceiling: 5000,
        bins: [1],
        count: 1,
      }}
      updateListing={() => {}}
      ceiling={5000}
      currency="JPY"
    />,
    search,
    "JPY",
  );
  expect(html).toContain('value="500"');
  expect(html).toContain('value="1000"');
  expect(html).toContain('aria-valuetext="500 JPY"');
});
