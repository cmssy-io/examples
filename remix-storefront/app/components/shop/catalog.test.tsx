import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Catalog } from "./catalog";
import { copyFor } from "../../lib/shop-copy";
import { MemoryRouter } from "react-router";
import { CurrencyProvider } from "./locale-ui";
// Isolate the filter UI from the cart provider and platform actions.
vi.mock("./product-card", () => ({
  ProductCard: ({ product }: { product: { title: string } }) => (
    <h3>{product.title}</h3>
  ),
}));
function renderCatalog(brandsAvailable: boolean) {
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
    <MemoryRouter initialEntries={["/c/all?brand=skf"]}>
      <CurrencyProvider currency="PLN">{grid}</CurrencyProvider>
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
