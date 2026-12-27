import { afterEach, expect, it, vi } from "vitest";
import { copyFor } from "../lib/shop-copy";

const cart = vi.hoisted(() => ({ setShippingAddress: vi.fn() }));
vi.mock("../services/cart", () => cart);
vi.mock("../shop/context", () => ({
  shopContext: "shop",
  shopAuth: (shop: { auth: unknown }) => shop.auth,
  clearCartToken: () => {},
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

afterEach(() => cart.setShippingAddress.mockReset());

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
