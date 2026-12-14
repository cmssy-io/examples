import { beforeEach, describe, expect, it, vi } from "vitest";
import { copyFor } from "@/lib/shop-copy";
import {
  addItemAction,
  checkoutAction,
  payMyOrderAction,
  payOrderAction,
} from "./cart";

const state = vi.hoisted(() => ({
  preview: true,
  addToCart: vi.fn().mockResolvedValue({ items: [] }),
  checkout: vi.fn().mockResolvedValue({ id: "order", total: 669 }),
  order: vi.fn(),
  payment: vi.fn().mockResolvedValue(null),
  clearCartToken: vi.fn(),
}));

vi.mock("@/services/orders", () => ({
  getMyOrder: state.order,
  fetchOrderByToken: state.order,
}));
vi.mock("@/services/payments", () => ({ createPaymentSession: state.payment }));
vi.mock("@/lib/cmssy/cart-cookie", () => ({
  clearCartToken: state.clearCartToken,
}));
vi.mock("@/lib/cmssy/channel-cookie", () => ({}));
vi.mock("@/lib/site-url", () => ({ siteUrl: () => "" }));
vi.mock("next/headers", () => ({
  draftMode: async () => ({ isEnabled: state.preview }),
}));
vi.mock("@/lib/locale", () => ({
  localePath: (path: string) => path,
  shopLocale: async () => ({ locale: "pl" }),
}));
vi.mock("@/services/cart", () => ({
  addToCart: state.addToCart,
  checkout: state.checkout,
}));

describe("storefront preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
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
