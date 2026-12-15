import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Catalog } from "./catalog";
import { copyFor } from "../../lib/shop-copy";
import { LocaleProvider } from "./locale-ui";
// Isolate the filter UI from the cart provider and platform actions.
vi.mock("./product-card", () => ({
  ProductCard: ({ product }: { product: { title: string } }) => (
    <h3>{product.title}</h3>
  ),
}));
function renderCatalog(brandsAvailable: boolean, search = "?brand=skf") {
  const grid = (
    <Catalog
      brandsAvailable={brandsAvailable}
      pageSize={2}
      categorySlug="all"
      category={null}
      categories={[]}
      products={[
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
      ]}
    />
  );
  return renderToStaticMarkup(
    <LocaleProvider
      value={{
        locale: "en",
        defaultLocale: "en",
        locales: ["en"],
        pathname: "/c/all",
        search,
        currency: "PLN",
      }}
    >
      {grid}
    </LocaleProvider>,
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
    const failed = renderCatalog(false, search);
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
  expect(renderCatalog(true, "?q=missing")).toContain(
    copyFor("en").noProductsFound,
  );
});

it("keeps price controls mounted when an intermediate maximum hides all SKU matches", () => {
  const copy = copyFor("en");
  const limited = renderCatalog(false, "?q=BRG&max=0.1");
  expect(limited).toContain(copy.noNameOrSku);
  expect(limited).toContain(">" + copy.price + "<");
  expect(limited).toContain(copy.filtersToggle);
  expect(renderCatalog(false, "?q=-&max=0.1")).not.toContain(copy.noNameOrSku);
  expect(limited).toContain(copy.clearSearch);
  expect(limited).not.toContain(copy.noProductsFound);
  expect(limited).not.toContain(copy.showResults + " (0)");
  expect(limited).not.toContain("Test bearing");
  expect(renderCatalog(false, "?q=BRG&max=1")).toContain("Test bearing");
});
