import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ListingNavigationProvider, CurrencyProvider } from "./locale-ui";
import { Catalog } from "./catalog";

vi.mock("next/navigation", () => ({
  usePathname: () => "/c/all",
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("brand=skf"),
}));
vi.mock("./product-card", () => ({ ProductCard: () => null }));

it("keeps mobile reset enabled for a brand in the URL when no brands are available", () => {
  const html = renderToStaticMarkup(
    <CurrencyProvider currency="PLN">
      <ListingNavigationProvider>
        <Catalog
          products={[]}
          categories={[]}
          categorySlug="all"
          summary={{
            limited: false,
            brandsAvailable: true,
            page: 1,
            pages: 1,
            total: 0,
            names: new Map(),
            stockCounts: new Map(),
            brandCounts: new Map(),
            factor: 100,
            currency: "PLN",
            priceVisible: true,
            bins: [],
            ceiling: 2100,
          }}
          priceNotice={null}
          nextChangeAt={null}
          serverTime={0}
        />
      </ListingNavigationProvider>
    </CurrencyProvider>,
  );
  const sheet = html.split("<dialog")[1].split("</dialog>")[0];
  const reset = sheet.match(/<button[^>]*>Reset<\/button>/);
  expect(reset).not.toBeNull();
  expect(reset?.[0]).not.toContain("disabled");
});
