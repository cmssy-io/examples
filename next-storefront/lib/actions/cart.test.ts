import { beforeEach, describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { copyFor } from "@/lib/shop-copy";
import {
  addItemAction,
  checkoutAction,
  getCartAction,
  payMyOrderAction,
  payOrderAction,
} from "./cart";

const state = vi.hoisted(() => ({
  preview: true,
  getCart: vi.fn(),
  headers: vi.fn(),
  locales: vi.fn(),
  addToCart: vi.fn().mockResolvedValue({ items: [] }),
  checkout: vi.fn().mockResolvedValue({ id: "order", total: 669 }),
  order: vi.fn(),
  payment: vi.fn().mockResolvedValue(null),
  clearCartToken: vi.fn(),
  clearChannelCookie: vi.fn(),
}));

vi.mock("@/services/orders", () => ({
  getMyOrder: state.order,
  fetchOrderByToken: state.order,
}));
vi.mock("@/services/payments", () => ({ createPaymentSession: state.payment }));
vi.mock("@/lib/cmssy/cart-cookie", () => ({
  clearCartToken: state.clearCartToken,
}));
vi.mock("@/lib/cmssy/channel-cookie", () => ({
  clearChannelCookie: state.clearChannelCookie,
}));
vi.mock("@/lib/site-url", () => ({ siteUrl: () => "" }));
vi.mock("next/headers", () => ({
  headers: state.headers,
  draftMode: async () => ({ isEnabled: state.preview }),
}));
vi.mock("@/services/site", () => ({ resolveSiteLocales: state.locales }));
vi.mock("@/services/cart", () => ({
  addToCart: state.addToCart,
  getCart: state.getCart,
  checkout: state.checkout,
}));

describe("storefront preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.headers.mockResolvedValue(new Headers({ "x-cmssy-locale": "pl" }));
    state.locales.mockResolvedValue({
      defaultLocale: "en",
      locales: ["en", "pl"],
    });
  });
  it("blocks cart writes and checkout before contacting commerce", async () => {
    state.preview = true;
    const refusal = { error: copyFor("pl").previewReadOnly };
    expect(await addItemAction({ recordId: "kit", quantity: 1 })).toEqual(
      refusal,
    );
    expect(
      await checkoutAction({
        customerEmail: "buyer@example.org",
        poNumber: null,
        customerNote: null,
        customFields: null,
        shippingAddress: null,
        expectedTotal: 299.99,
      }),
    ).toEqual(refusal);
    expect(await payOrderAction("order", "token")).toEqual(refusal);
    expect(await payMyOrderAction("order")).toEqual(refusal);
    expect(state.clearCartToken).not.toHaveBeenCalled();
    expect(state.order).not.toHaveBeenCalled();
    expect(state.payment).not.toHaveBeenCalled();
    expect(state.addToCart).not.toHaveBeenCalled();
    expect(state.checkout).not.toHaveBeenCalled();
  });

  it("returns copy when the cart and site config both fail", async () => {
    state.preview = false;
    state.headers.mockResolvedValue(new Headers());
    state.locales.mockRejectedValue(new Error("offline"));
    state.addToCart.mockRejectedValueOnce(
      new CmssyError("TIMEOUT", "cmssy: timeout"),
    );

    expect(await addItemAction({ recordId: "kit", quantity: 1 })).toEqual({
      error: copyFor("en").shopNotAnswering,
    });
    expect(state.locales).toHaveBeenCalledOnce();
  });

  it("tells the page to leave a channel that a cart refresh finds gone", async () => {
    const message = "Unknown sales channel";
    state.getCart.mockRejectedValueOnce(
      new CmssyGraphqlError(message, [
        {
          message,
          extensions: { code: "BAD_USER_INPUT", channel: "plant" },
        },
      ]),
    );
    expect(await getCartAction()).toEqual({
      error: copyFor("pl").channelUnavailable,
      leaveChannel: true,
    });
    expect(state.clearChannelCookie).toHaveBeenCalledOnce();
  });

  it("distinguishes a failed refresh from an empty cart", async () => {
    state.getCart.mockRejectedValueOnce(
      new CmssyError("NETWORK_ERROR", "fetch failed"),
    );
    expect(await getCartAction()).toEqual({
      error: copyFor("pl").shopNotAnswering,
    });
    state.getCart.mockResolvedValueOnce(null);
    expect(await getCartAction()).toEqual({ cart: null });
    expect(state.locales).not.toHaveBeenCalled();
  });

  it.each([
    { payment: { allowed: false }, reservation: null },
    { payment: { allowed: true }, reservation: { status: "HELD" } },
  ])(
    "does not start standard checkout for a blocked or external order %o",
    async (facts) => {
      state.preview = false;
      state.order.mockResolvedValue({
        id: "order",
        state: "open",
        balanceDue: 1100,
        paymentStatus: "unpaid",
        ...facts,
      });
      const error = copyFor("pl").onlinePaymentUnavailable;
      expect(await payMyOrderAction("order")).toEqual({ error });
      expect(await payOrderAction("order", "token")).toEqual({ error });
      expect(state.payment).not.toHaveBeenCalled();
    },
  );

  it("refuses a second charge after a refund even with a positive balance", async () => {
    state.preview = false;
    const order = {
      id: "order",
      state: "open",
      balanceDue: 6000,
      payment: { allowed: true },
      reservation: null,
    };
    state.order.mockResolvedValue({
      ...order,
      paymentStatus: "partially_refunded",
    });
    const error = copyFor("pl").onlinePaymentUnavailable;
    expect(await payOrderAction("order", "token")).toEqual({ error });
    expect(await payMyOrderAction("order")).toEqual({ error });
    expect(state.payment).not.toHaveBeenCalled();

    state.order.mockResolvedValue({
      ...order,
      paymentStatus: "partially_paid",
    });
    state.payment.mockImplementationOnce(async ({ stillPayable }) =>
      (await stillPayable()) ? "payment-url" : null,
    );
    expect(await payMyOrderAction("order")).toEqual({ url: "payment-url" });
    expect(state.payment).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 6000 }),
    );
  });

  it.each([
    ["member", null],
    ["guest", "token"],
  ])("rechecks the %s order after Stripe responds", async (_buyer, token) => {
    state.preview = false;
    const due = {
      id: "order",
      state: "open",
      paymentStatus: "partially_paid",
      balanceDue: 6000,
      currency: "PLN",
      customerEmail: "guest@example.test",
      payment: { allowed: true },
      reservation: null,
    };
    state.order.mockResolvedValueOnce(due).mockResolvedValueOnce({
      ...due,
      paymentStatus: "partially_refunded",
      payment: { allowed: false },
    });
    state.payment.mockImplementationOnce(async ({ stillPayable }) =>
      (await stillPayable()) ? "payment-url" : null,
    );
    const result = token
      ? await payOrderAction("order", token)
      : await payMyOrderAction("order");
    expect(state.order).toHaveBeenCalledTimes(2);
    expect(state.order.mock.calls[1]).toEqual(state.order.mock.calls[0]);
    expect(result).toEqual({ error: copyFor("pl").onlinePaymentUnavailable });
  });

  it("withholds the URL without revoking a session if member access is lost", async () => {
    state.preview = false;
    state.order
      .mockResolvedValueOnce({
        id: "order",
        state: "open",
        paymentStatus: "unpaid",
        payment: { allowed: true },
        reservation: null,
        balanceDue: 1100,
      })
      .mockResolvedValueOnce(null);
    const observe = vi.fn();
    state.payment.mockImplementationOnce(async ({ stillPayable }) => {
      observe(await stillPayable());
      return null;
    });
    expect(await payMyOrderAction("order")).toEqual({
      error: copyFor("pl").onlinePaymentUnavailable,
    });
    expect(observe).toHaveBeenCalledWith(null);
  });

  it("keeps live purchases available", async () => {
    state.preview = false;
    expect(
      await checkoutAction({
        customerEmail: "buyer@example.org",
        poNumber: null,
        customerNote: null,
        customFields: null,
        shippingAddress: null,
        expectedTotal: 669,
      }),
    ).toEqual({ order: { id: "order", total: 669 }, paymentUrl: null });
    expect(state.payment).toHaveBeenCalledOnce();
    expect(state.clearCartToken).toHaveBeenCalledOnce();
    expect(await addItemAction({ recordId: "kit", quantity: 1 })).toEqual({
      cart: { items: [] },
    });
  });
});
