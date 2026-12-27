import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { Cart } from "../../graphql/types";
import { CartDrawer } from "./cart-drawer";
import { CartView } from "./cart-view";
import { MemoryRouter } from "react-router";
import { CartProvider } from "./cart-provider";
import { CurrencyProvider, LocaleProvider } from "./locale-ui";
import { CartUiContext, useCartUiState } from "./cart-ui";

const cart = {
  items: [
    {
      id: "line",
      recordId: "p",
      snapshot: { name: "Bearing", price: 100 },
      quantity: 1,
      unitPrice: 100,
    },
  ],
  itemCount: 1,
  availableShippingMethods: [],
  taxSummary: [],
  subtotal: 100,
  totalGross: 100,
} as unknown as Cart;

function renderCart(productNames: Record<string, string>, add = false) {
  function OpenCart() {
    const ui = useCartUiState(productNames);
    if (!ui.drawerOpen) {
      if (add) ui.announceAdded("p", "Nowe łożysko");
      else ui.openDrawer();
    }
    return (
      <CartUiContext.Provider value={ui}>
        <CartView orderFields={[]} countries={null} />
        <CartDrawer />
      </CartUiContext.Provider>
    );
  }
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={["/pl/cart"]}>
      <LocaleProvider
        value={{ locale: "pl", defaultLocale: "en", locales: ["en", "pl"] }}
      >
        <CurrencyProvider currency="PLN">
          <CartProvider initialCart={cart}>
            <OpenCart />
          </CartProvider>
        </CurrencyProvider>
      </LocaleProvider>
    </MemoryRouter>,
  );
}

function expectNames(html: string, name: string) {
  const [view, drawer] = html.split('role="dialog"');
  expect(view).toContain(`>${name}</span>`);
  expect(view).toContain(`aria-label="Ilość: ${name}"`);
  expect(drawer).toContain(`>${name}</div>`);
}

it("renders localized lines and quantity", () => {
  expectNames(renderCart({ p: "Łożysko" }), "Łożysko");
});

it("falls back to the snapshot in both carts", () => {
  expectNames(renderCart({}), "Bearing");
});

it("remembers a name announced on add in both carts", () => {
  expectNames(renderCart({ p: "Łożysko" }, true), "Nowe łożysko");
});

it("announces the added product in the panel, above its lines", () => {
  const drawer = renderCart({ p: "Łożysko" }, true).split('role="dialog"')[1];
  const panel = drawer.slice(0, drawer.indexOf("</aside>"));
  expect(panel.split('role="status"')[1]).toContain(">Nowe łożysko</div>");
});
