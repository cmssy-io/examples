import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Product } from "@/lib/catalog";
import {
  ListingNavigationProvider,
  CurrencyProvider,
  LocaleProvider,
} from "./locale-ui";
import { Catalog } from "./catalog";
import { listingProduct } from "@/lib/listing";
import { BuyBox } from "./buy-box";
import { ProductCard } from "./product-card";

const pathname = vi.hoisted(() => ({ current: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams("q=bolt&page=2"),
}));
vi.mock("./cart-provider", () => ({ useCart: () => ({ preview: false }) }));
vi.mock("./cart-ui", () => ({ useCartUi: () => ({}) }));

const PRODUCT: Product = {
  id: "p1",
  title: "Anchor bolt",
  slug: "anchor-bolt",
  path: "/catalog/fasteners/anchor-bolt",
  sku: "AB-1",
  brand: null,
  categoryId: null,
  description: null,
  price: 2100,
  taxRate: 25,
  unit: "pcs",
  packaging: null,
  available: null,
  lowStockThreshold: null,
  specs: null,
  datasheetUrl: null,
  tiers: [{ minQty: 10, price: 1900 }],
  image: null,
  gallery: [],
  documents: [],
  video: null,
  fromPrice: 2100,
  hasVariants: true,
  variantCount: 2,
  variants: [],
};

function render(locale: string, currency: string | null): string {
  pathname.current = locale === "en" ? "/c/all" : `/${locale}/c/all`;
  const html = renderToStaticMarkup(
    <LocaleProvider
      value={{ locale, defaultLocale: "en", locales: ["en", "no"] }}
    >
      <CurrencyProvider currency={currency}>
        <ProductCard product={PRODUCT} />
      </CurrencyProvider>
    </LocaleProvider>,
  );
  return html.replace(/\s/g, " ");
}

describe("ProductCard in a NOK workspace", () => {
  it("renders one server page without slicing twice and keeps localized links for all three product targets", () => {
    pathname.current = "/no/c/all";
    const html = renderToStaticMarkup(
      <LocaleProvider
        value={{ locale: "no", defaultLocale: "en", locales: ["en", "no"] }}
      >
        <CurrencyProvider currency="NOK">
          <ListingNavigationProvider>
            <Catalog
              products={[listingProduct(PRODUCT)]}
              categories={[]}
              categorySlug="all"
              summary={{
                limited: false,
                brandsAvailable: true,
                devices: new Map(),
                devicesIncomplete: false,
                page: 2,
                pages: 2,
                total: 2,
                names: new Map(),
                stockCounts: new Map(),
                brandCounts: new Map(),
                factor: 100,
                currency: "NOK",
                priceVisible: true,
                bins: [],
                ceiling: 2100,
              }}
              priceNotice="Channel price notice"
              nextChangeAt="2026-01-01T00:00:00Z"
              serverTime={Date.parse("2025-12-31T23:59:55Z")}
            />
          </ListingNavigationProvider>
        </CurrencyProvider>
      </LocaleProvider>,
    );
    expect(
      html.match(/href="\/no\/catalog\/fasteners\/anchor-bolt"/g),
    ).toHaveLength(3);
    expect(html).toContain('href="/no/c/all?q=bolt"');
    expect(html).not.toContain("Channel price notice");
  });

  it("prices in kroner on the Norwegian shop", () => {
    const html = render("no", "NOK");
    expect(html).toContain("21,00 kr");
    expect(html).toContain("19,00 kr");
    expect(html).not.toContain("€");
  });

  it("prices in NOK on the English shop", () => {
    const html = render("en", "NOK");
    expect(html).toContain("NOK 21.00");
    expect(html).not.toContain("€");
  });

  it("refuses to price without a currency provider", () => {
    expect(() =>
      renderToStaticMarkup(
        <LocaleProvider
          value={{ locale: "en", defaultLocale: "en", locales: ["en"] }}
        >
          <ProductCard product={PRODUCT} />
        </LocaleProvider>,
      ),
    ).toThrow("CurrencyProvider");
  });
});

it.each([0, 1, null])(
  "allows purchase except at zero stock (available %s)",
  (available) => {
    const product = {
      ...PRODUCT,
      available,
      hasVariants: false,
      variantCount: 0,
    };
    const renderShop = (detail: boolean) =>
      renderToStaticMarkup(
        <LocaleProvider
          value={{ locale: "en", defaultLocale: "en", locales: ["en"] }}
        >
          <CurrencyProvider currency="PLN">
            {detail ? (
              <BuyBox product={product} />
            ) : (
              <ProductCard product={product} />
            )}
          </CurrencyProvider>
        </LocaleProvider>,
      );
    const card = renderShop(false);
    const detail = renderShop(true);
    if (available === 0) {
      expect(card).toContain("Out of stock");
      expect(card).not.toContain("<button");
      expect(detail).toMatch(
        /<button[^>]*disabled[^>]*>Out of stock<\/button>/,
      );
      expect(detail).not.toMatch(/backorder/i);
    } else {
      expect(card).toMatch(
        /<button(?![^>]*disabled)[^>]*aria-label="Add[^"]*Anchor bolt"/,
      );
      expect(detail).toMatch(/<button(?![^>]*disabled)[^>]*>Add - /);
    }
  },
);
