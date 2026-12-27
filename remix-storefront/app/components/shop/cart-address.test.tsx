// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Cart } from "../../graphql/types";
import type { CountryOption } from "../../lib/shipping-countries";
import { copyFor } from "../../lib/shop-copy";
import { CartView } from "./cart-view";
import { CartProvider } from "./cart-provider";
import { CartUiContext, useCartUiState } from "./cart-ui";
import { CurrencyProvider, LocaleProvider } from "./locale-ui";

const actions = vi.hoisted(() => ({
  setShippingAddressAction: vi.fn(),
  setShippingAction: vi.fn(),
  checkoutAction: vi.fn(),
}));
vi.mock("../../lib/actions/cart", () => actions);

const copy = copyFor("en");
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
  shippingMethod: null,
  availableShippingMethods: [],
  taxSummary: [],
  subtotal: 100,
  totalGross: 100,
} as unknown as Cart;
const quoted = {
  ...cart,
  availableShippingMethods: [
    { id: "courier", label: "Courier", price: 2490, etaLabel: null },
  ],
} as Cart;
const picked = {
  ...quoted,
  shippingMethod: { id: "courier", label: "Courier", price: 2490 },
} as Cart;
const countries = [
  { code: "PL", name: "Poland" },
  { code: "US", name: "United States" },
];

let root: Root;
let container: HTMLElement;

function Shop({ children }: { children: ReactNode }) {
  const ui = useCartUiState({});
  return (
    <MemoryRouter initialEntries={["/cart"]}>
      <LocaleProvider
        value={{ locale: "en", defaultLocale: "en", locales: ["en"] }}
      >
        <CurrencyProvider currency="PLN">
          <CartProvider initialCart={cart}>
            <CartUiContext.Provider value={ui}>
              {children}
            </CartUiContext.Provider>
          </CartProvider>
        </CurrencyProvider>
      </LocaleProvider>
    </MemoryRouter>
  );
}

async function open(options: CountryOption[] | null = countries) {
  await act(async () => {
    root.render(
      <Shop>
        <CartView orderFields={[]} countries={options} />
      </Shop>,
    );
  });
}

function field(name: string): HTMLInputElement | HTMLSelectElement {
  const found = container.querySelector<HTMLInputElement | HTMLSelectElement>(
    `[name="${name}"]`,
  );
  if (!found) throw new Error(`no field ${name}`);
  return found;
}

async function change(name: string, value: string) {
  await act(async () => {
    const target = field(name);
    target.focus();
    const prototype = Object.getPrototypeOf(target);
    Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
      target,
      value,
    );
    target.dispatchEvent(
      new Event(target instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      }),
    );
  });
}

async function fill(name: string, value: string) {
  await change(name, value);
  await act(async () => field(name).blur());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const action of Object.values(actions)) action.mockReset();
  actions.setShippingAddressAction.mockResolvedValue({ cart: quoted });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it("gives the cart the address once it is complete and shows the methods it answers with", async () => {
  await open();
  expect(container.textContent).toContain(copy.deliveryNeedsAddress);

  await fill("country", "PL");
  await fill("name", "Jan Test");
  await fill("line1", "Prosta 1");
  await fill("postalCode", "00-001");
  await change("city", "Wars");
  expect(actions.setShippingAddressAction).not.toHaveBeenCalled();
  await fill("city", "Warszawa");

  expect(actions.setShippingAddressAction).toHaveBeenCalledExactlyOnceWith({
    name: "Jan Test",
    company: null,
    line1: "Prosta 1",
    line2: null,
    postalCode: "00-001",
    city: "Warszawa",
    region: null,
    country: "PL",
    phone: null,
    vatId: null,
  });
  expect(container.textContent).not.toContain(copy.deliveryNeedsAddress);
  expect(container.querySelector('[name="shippingMethod"]')).not.toBeNull();
});

it("gives the cart an address the browser filled in from another field", async () => {
  await open();
  await change("country", "PL");
  await change("name", "Jan Test");
  await change("line1", "Prosta 1");
  await change("postalCode", "00-001");
  await change("city", "Warszawa");
  expect(actions.setShippingAddressAction).not.toHaveBeenCalled();

  await fill("customerEmail", "jan@example.com");
  expect(actions.setShippingAddressAction).toHaveBeenCalledTimes(1);
});

async function fillWarsaw() {
  await fill("country", "PL");
  await fill("name", "Jan Test");
  await fill("line1", "Prosta 1");
  await fill("postalCode", "00-001");
  await fill("city", "Warszawa");
}

async function submit() {
  await act(async () => {
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}

it("quotes an address changed right before the order and lets the buyer look first", async () => {
  actions.checkoutAction.mockRejectedValue(new Error("offline"));
  await open();
  await fillWarsaw();
  await change("postalCode", "00-002");
  await submit();

  expect(actions.setShippingAddressAction).toHaveBeenLastCalledWith(
    expect.objectContaining({ postalCode: "00-002" }),
  );
  expect(actions.checkoutAction).not.toHaveBeenCalled();
  expect(container.textContent).toContain(copy.addressChanged);

  await submit();
  expect(container.textContent).not.toContain(copy.addressChanged);
  expect(actions.checkoutAction).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      shippingAddress: expect.objectContaining({ postalCode: "00-002" }),
    }),
  );
});

it("says which part is missing when the address holds only spaces", async () => {
  await open();
  await fillWarsaw();
  await change("city", "  ");
  await submit();

  expect(container.textContent).toContain(copy.addressIncomplete);
  expect(actions.checkoutAction).not.toHaveBeenCalled();
});

it("keeps the delivery method picked while the address is still on its way", async () => {
  await open();
  await fillWarsaw();
  let answer: () => void = () => {};
  actions.setShippingAddressAction.mockReturnValue(
    new Promise((resolve) => {
      answer = () => resolve({ cart: quoted });
    }),
  );
  actions.setShippingAction.mockResolvedValue({ cart: picked });

  await fill("city", "Radom");
  await act(async () => {
    container
      .querySelector<HTMLInputElement>('[name="shippingMethod"]')
      ?.click();
  });
  expect(actions.setShippingAction).not.toHaveBeenCalled();

  await act(async () => answer());
  expect(actions.setShippingAction).toHaveBeenCalledExactlyOnceWith("courier");
  expect(
    container.querySelector<HTMLInputElement>('[name="shippingMethod"]')
      ?.checked,
  ).toBe(true);
});

it("saves every address and delivery method in the order the buyer chose them", async () => {
  const order: string[] = [];
  const answers: (() => void)[] = [];
  await open();
  await fillWarsaw();
  await fill("region", "NY");
  actions.setShippingAddressAction.mockImplementation(({ country }) => {
    order.push(country);
    return new Promise((resolve) => {
      answers.push(() => resolve({ cart: quoted }));
    });
  });
  actions.setShippingAction.mockImplementation(async (id) => {
    order.push(id);
    return { cart: picked };
  });

  await change("country", "US");
  await change("country", "PL");
  await act(async () => {
    container
      .querySelector<HTMLInputElement>('[name="shippingMethod"]')
      ?.click();
  });
  await change("country", "US");
  await change("country", "PL");
  expect(order).toEqual(["US"]);
  await act(async () => answers[0]());
  expect(order).toEqual(["US", "PL"]);
  await act(async () => answers[1]());
  expect(order).toEqual(["US", "PL", "courier", "US"]);
  await act(async () => answers[2]());
  expect(order).toEqual(["US", "PL", "courier", "US", "PL"]);
  await act(async () => answers[3]());
});

it("sends the total on the screen and shows the new one when it changed", async () => {
  const repriced = { ...picked, totalGross: 7777 } as Cart;
  actions.setShippingAddressAction.mockResolvedValue({ cart: picked });
  actions.checkoutAction
    .mockResolvedValueOnce({ error: copy.pricesUpdatedReview, cart: repriced })
    .mockResolvedValueOnce({ error: copy.pricesUpdatedReview, cart: null })
    .mockRejectedValueOnce(new Error("offline"));
  await open();
  await fillWarsaw();
  await submit();

  expect(container.textContent).toContain(copy.pricesUpdatedReview);
  expect(container.textContent).toContain("77.77");

  await submit();
  expect(container.textContent).toContain(copy.pricesUpdatedReview);
  expect(container.textContent).toContain("77.77");

  await submit();
  expect(
    actions.checkoutAction.mock.calls.map(([input]) => input.expectedTotal),
  ).toEqual([100, 7777, 7777]);
});

it("asks the cart again when only the country changes", async () => {
  await open();
  await fillWarsaw();
  await fill("region", "NY");
  actions.setShippingAddressAction.mockClear();

  await change("country", "US");
  expect(actions.setShippingAddressAction).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ country: "US", region: "NY" }),
  );
});

it("asks for a state only in the countries that need one", async () => {
  await open();
  await change("country", "PL");
  expect((field("region") as HTMLInputElement).required).toBe(false);
  await change("country", "US");
  expect((field("region") as HTMLInputElement).required).toBe(true);
});

it("offers the countries the shop ships to, or a code when it ships everywhere", async () => {
  await open();
  expect(
    [...container.querySelectorAll("#country option")].map(
      (option) => option.textContent,
    ),
  ).toEqual([copy.selectCountry, "Poland", "United States"]);

  await open(null);
  expect(field("country").tagName).toBe("INPUT");
});
