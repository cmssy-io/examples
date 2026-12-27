import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Cart } from "../../graphql/types";
import { CartDrawer } from "./cart-drawer";
import { CartView } from "./cart-view";
import { ShopIsland } from "./island";
import {
  $addedNames,
  closeDrawer,
  dismissToast,
  openDrawer,
  announceAdded,
} from "./cart-ui";

vi.mock("../../lib/actions/cart", () => ({}));

afterEach(() => {
  $addedNames.set({});
  closeDrawer();
  dismissToast();
});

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
  const location = {
    locale: "pl",
    defaultLocale: "en",
    locales: ["en", "pl"],
    pathname: "/cart",
    search: "",
    currency: "PLN",
  };
  const state = { location, productNames, cart };
  if (add) announceAdded("p", "Nowe łożysko");
  else openDrawer();
  return (
    renderToStaticMarkup(
      <ShopIsland state={state}>
        <CartView orderFields={[]} countries={null} />
      </ShopIsland>,
    ) +
    renderToStaticMarkup(
      <ShopIsland state={state}>
        <CartDrawer />
      </ShopIsland>,
    )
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
