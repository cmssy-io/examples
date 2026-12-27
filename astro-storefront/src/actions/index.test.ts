import { afterEach, expect, it, vi } from "vitest";
import { copyFor } from "../lib/shop-copy";

const cart = vi.hoisted(() => ({ checkoutOrReview: vi.fn() }));
const clearCartToken = vi.hoisted(() => vi.fn());
vi.mock("astro:actions", () => ({
  ActionError: class extends Error {},
  defineAction: (action: unknown) => action,
}));
vi.mock("../services/cart", () => cart);
vi.mock("../shop/context", () => ({
  shopAuth: (shop: { auth: unknown }) => shop.auth,
  clearCartToken,
}));

const { server } = await import("./index");
const { input: schema, handler } = server.cart.checkout as unknown as {
  input: { safeParse(value: unknown): { success: boolean; data?: unknown } };
  handler(input: unknown, context: unknown): Promise<unknown>;
};
const auth = { cartToken: "cart-1", visitorAddress: null };
const purchase = {
  locale: "pl",
  customerEmail: "jan@example.com",
  expectedTotal: 2485,
};

function send(value: unknown) {
  return handler(schema.safeParse(value).data, { locals: { shop: { auth } } });
}

afterEach(() => {
  cart.checkoutOrReview.mockReset();
  clearCartToken.mockReset();
});

it("places the order at the total the buyer saw", async () => {
  cart.checkoutOrReview.mockResolvedValue({ order: { id: "o1" } });
  expect(await send(purchase)).toEqual({ order: { id: "o1" } });
  expect(cart.checkoutOrReview).toHaveBeenCalledExactlyOnceWith(
    auth,
    expect.objectContaining({ expectedTotal: 2485 }),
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
  "refuses a checkout whose total shown is %j",
  (expectedTotal) => {
    expect(schema.safeParse(purchase).success).toBe(true);
    expect(schema.safeParse({ ...purchase, expectedTotal }).success).toBe(
      false,
    );
  },
);
