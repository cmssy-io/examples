import { afterEach, expect, it, vi } from "vitest";
import { copyFor } from "../lib/shop-copy";

const cart = vi.hoisted(() => ({
  setShippingAddress: vi.fn(),
  checkoutOrReview: vi.fn(),
}));
const clearCartToken = vi.hoisted(() => vi.fn());
vi.mock("../services/cart", () => cart);
vi.mock("../shop/context", () => ({
  shopContext: "shop",
  shopAuth: (shop: { auth: unknown }) => shop.auth,
  clearCartToken,
}));

const { action } = await import("./api-cart");
const auth = { cartToken: "cart-1", visitorAddress: null };

function send(body: unknown) {
  return action({
    request: new Request("https://shop.test/api/cart", {
      method: "POST",
      headers: { "x-cmssy-locale": "pl" },
      body: JSON.stringify(body),
    }),
    context: { get: () => ({ auth }) },
  } as unknown as Parameters<typeof action>[0]);
}

const address = {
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
};

afterEach(() => {
  cart.setShippingAddress.mockReset();
  cart.checkoutOrReview.mockReset();
  clearCartToken.mockReset();
  vi.restoreAllMocks();
});

it("gives the cart the delivery address and answers with the cart", async () => {
  cart.setShippingAddress.mockResolvedValue({ id: "c1" });
  expect(
    await send({ intent: "setShippingAddress", shippingAddress: address }),
  ).toEqual({ cart: { id: "c1" } });
  expect(cart.setShippingAddress).toHaveBeenCalledExactlyOnceWith(
    auth,
    address,
  );
});

it.each([
  ["an incomplete", { shippingAddress: { ...address, city: " " } }],
  ["an empty", { shippingAddress: null }],
  ["no", {}],
])(
  "answers %s address in the shop's language and keeps the cart's",
  async (_name, body) => {
    expect(await send({ intent: "setShippingAddress", ...body })).toEqual({
      error: copyFor("pl").addressIncomplete,
    });
    expect(cart.setShippingAddress).not.toHaveBeenCalled();
  },
);

const purchase = {
  intent: "checkout",
  customerEmail: "jan@example.com",
  shippingAddress: address,
  expectedTotal: 2485,
};

it("places the order at the total the buyer saw", async () => {
  cart.checkoutOrReview.mockResolvedValue({ order: { id: "o1" } });
  expect(await send(purchase)).toEqual({ order: { id: "o1" } });
  expect(cart.checkoutOrReview).toHaveBeenCalledExactlyOnceWith(
    auth,
    expect.objectContaining({ expectedTotal: 2485, shippingAddress: address }),
  );
  expect(clearCartToken).toHaveBeenCalledOnce();
});

it("answers with the changed cart and keeps the buyer's cart cookie", async () => {
  cart.checkoutOrReview.mockResolvedValue({ review: { id: "c1" } });
  expect(await send(purchase)).toEqual({
    error: copyFor("pl").pricesUpdatedReview,
    cart: { id: "c1" },
  });
  expect(clearCartToken).not.toHaveBeenCalled();
});

it("does not promise new prices when the changed cart could not be read", async () => {
  cart.checkoutOrReview.mockResolvedValue({ review: null });
  expect(await send(purchase)).toEqual({
    error: copyFor("pl").shopNotAnswering,
    cart: null,
  });
  expect(clearCartToken).not.toHaveBeenCalled();
});

it.each([[undefined], [null], ["2485"], [24.85]])(
  "places no order when the total shown is %j",
  async (expectedTotal) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await send({ ...purchase, expectedTotal })).toEqual({
      error: copyFor("pl").checkoutFailed,
    });
    expect(cart.checkoutOrReview).not.toHaveBeenCalled();
  },
);
