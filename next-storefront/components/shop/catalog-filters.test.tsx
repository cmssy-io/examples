import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ListingNavigationProvider, CurrencyProvider } from "./locale-ui";
import { Catalog } from "./catalog";

let query = "";
vi.mock("@/lib/catalog-models", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/catalog-models")>()),
  get PHONE_FILTER() {
    return query.startsWith("compatible=");
  },
  get STARTER_CATALOG() {
    return query.startsWith("compatible=");
  },
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/c/all",
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock("./product-card", () => ({ ProductCard: () => null }));

function render(params: string, devices = new Map<string, string>()) {
  query = params;
  return renderToStaticMarkup(
    <CurrencyProvider currency="PLN">
      <ListingNavigationProvider>
        <Catalog
          products={[]}
          categories={[]}
          categorySlug="all"
          summary={{
            limited: false,
            brandsAvailable: true,
            devices,
            devicesIncomplete: false,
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
}

function expectMobileReset(html: string) {
  const sheet = html.split("<dialog")[1].split("</dialog>")[0];
  const reset = sheet.match(/<button[^>]*>Reset<\/button>/);
  expect(reset).not.toBeNull();
  expect(reset?.[0]).not.toContain("disabled");
}

it("keeps mobile reset enabled for a brand in the URL when no brands are available", () => {
  expectMobileReset(render("brand=skf"));
});

it("shows a removable model and counts the phone alone for mobile reset", () => {
  const html = render("compatible=abc", new Map([["abc", "Phone 251"]]));
  expect(html).toContain('aria-label="Remove filter - Phone 251"');
  expect(html).toContain("Phone model");
  expect(html).toMatch(/Filters<span>1<\/span>/);
  expectMobileReset(html);
  const stale = render("compatible=abc");
  expect(stale).toContain(
    'aria-label="Remove filter - Unavailable phone model"',
  );
  expectMobileReset(stale);
});
