"use server";

import { draftMode } from "next/headers";
import type { ShippingAddressInput } from "@/graphql/generated/graphql";
import type {
  Cart,
  CheckoutOrder,
  Order,
  PublicOrder,
  SkuMatch,
} from "@/graphql/types";
import * as cart from "@/services/cart";
import { fetchOrderByToken, getMyOrder } from "@/services/orders";
import { createPaymentSession } from "@/services/payments";
import { acceptsPayment } from "@/lib/stripe";
import { customerMessage } from "@/lib/cmssy/api-refusal";
import { clearCartToken } from "@/lib/cmssy/cart-cookie";
import { clearChannelCookie } from "@/lib/cmssy/channel-cookie";
import { cartFailure, type CartFailure } from "@/lib/cart-errors";
import { parseShippingAddress } from "@/lib/cmssy/shipping-address";
import { actionCopy, localePath, shopLocale } from "@/lib/locale";
import { siteUrl } from "@/lib/site-url";

export type CartResult = { cart: Cart } | CartFailure;

async function failure(
  err: unknown,
  fallback: "cartActionFailed" | "checkoutFailed" = "cartActionFailed",
): Promise<CartFailure> {
  const copy = await actionCopy();
  const result = cartFailure(err, copy, copy[fallback]);
  if (result.leaveChannel) await clearChannelCookie();
  return result;
}

async function previewRefusal() {
  if (!(await draftMode()).isEnabled) return null;
  return { error: (await actionCopy()).previewReadOnly };
}

async function settle(work: () => Promise<Cart>): Promise<CartResult> {
  const refusal = await previewRefusal();
  if (refusal) return refusal;
  try {
    return { cart: await work() };
  } catch (err) {
    return failure(err);
  }
}

export async function getCartAction(): Promise<
  { cart: Cart | null } | CartFailure
> {
  try {
    return { cart: await cart.getCart() };
  } catch (err) {
    return failure(err);
  }
}

export async function addItemAction(input: {
  recordId: string;
  quantity: number;
  variantSelections?: Record<string, string>;
}): Promise<CartResult> {
  return settle(() => cart.addToCart(input));
}

export async function updateItemAction(input: {
  itemId: string;
  quantity: number;
}): Promise<CartResult> {
  return settle(() => cart.updateItem(input));
}

export async function removeItemAction(itemId: string): Promise<CartResult> {
  return settle(() => cart.removeItem(itemId));
}

export async function clearCartAction(): Promise<CartResult> {
  return settle(() => cart.clearCart());
}

export async function applyDiscountAction(code: string): Promise<CartResult> {
  return settle(() => cart.applyDiscount(code));
}

export async function removeDiscountAction(): Promise<CartResult> {
  return settle(() => cart.removeDiscount());
}

export async function setShippingAction(
  shippingMethodId: string | null,
): Promise<CartResult> {
  return settle(() => cart.setShippingMethod(shippingMethodId));
}

export async function setShippingAddressAction(
  shippingAddress: ShippingAddressInput,
): Promise<CartResult> {
  return settle(() =>
    cart.setShippingAddress(parseShippingAddress(shippingAddress)),
  );
}

export async function mergeCartAction(): Promise<CartResult> {
  return settle(() => cart.mergeCart());
}

export type FindBySkuResult = { matches: SkuMatch[] } | { error: string };

export async function findBySkuAction(
  modelSlug: string,
  sku: string,
  locale: string,
): Promise<FindBySkuResult> {
  try {
    return { matches: await cart.findBySku(modelSlug, sku, locale) };
  } catch (err) {
    return failure(err);
  }
}

export type CheckoutResult =
  { order: CheckoutOrder; paymentUrl: string | null } | CartFailure;

async function confirmationUrl(
  orderId: string,
  accessToken: string | null,
): Promise<string> {
  const { locale, defaultLocale } = await shopLocale();
  const path = accessToken
    ? `/order/${orderId}?token=${encodeURIComponent(accessToken)}`
    : `/order/${orderId}`;
  return `${siteUrl()}${localePath(path, locale, defaultLocale)}`;
}

async function paymentUrlFor(order: {
  id: string;
  orderNumber: number | null;
  currency: string;
  customerEmail: string;
  accessToken: string | null;
  amount: number;
}): Promise<string | null> {
  const { locale } = await shopLocale();
  return createPaymentSession({
    orderId: order.id,
    orderNumber: order.orderNumber,
    currency: order.currency,
    amount: order.amount,
    customerEmail: order.customerEmail,
    confirmationUrl: await confirmationUrl(order.id, order.accessToken),
    async stillPayable() {
      const current = order.accessToken
        ? await fetchOrderByToken(order.id, order.accessToken)
        : await getMyOrder(order.id);
      if (!current || current.id !== order.id) return null;
      return (
        current.state !== "canceled" &&
        current.balanceDue === order.amount &&
        current.currency === order.currency &&
        current.customerEmail === order.customerEmail &&
        acceptsPayment(current)
      );
    },
    locale,
  });
}

export async function checkoutAction(input: {
  customerEmail: string;
  poNumber: string | null;
  customerNote: string | null;
  customFields: Record<string, unknown> | null;
  shippingAddress: ShippingAddressInput | null;
  expectedTotal: number;
}): Promise<CheckoutResult> {
  const refusal = await previewRefusal();
  if (refusal) return refusal;
  try {
    const order = await cart.checkout({
      customerEmail: input.customerEmail,
      poNumber: input.poNumber,
      customerNote: input.customerNote,
      customFields: input.customFields,
      shippingAddress: parseShippingAddress(input.shippingAddress),
      expectedTotal: input.expectedTotal,
    });
    await clearCartToken();
    let paymentUrl: string | null = null;
    try {
      paymentUrl = await paymentUrlFor({
        id: order.id,
        orderNumber: order.orderNumber ?? null,
        currency: order.currency,
        customerEmail: order.customerEmail,
        accessToken: order.accessToken ?? null,
        amount: order.total,
      });
    } catch (err) {
      console.error("checkout: order placed, payment session not created", err);
    }
    return { order, paymentUrl };
  } catch (err) {
    return failure(err, "checkoutFailed");
  }
}

export type PayOrderResult = { url: string } | { error: string };

async function payExistingOrder(
  order: Order | PublicOrder | null,
  accessToken: string | null,
): Promise<PayOrderResult> {
  const copy = await actionCopy();
  if (!order) return { error: copy.orderNotFound };
  if (order.state === "canceled") return { error: copy.orderCanceled };
  if (order.balanceDue <= 0) return { error: copy.orderAlreadyPaid };
  if (!acceptsPayment(order)) return { error: copy.onlinePaymentUnavailable };
  const url = await paymentUrlFor({
    id: order.id,
    orderNumber: order.orderNumber ?? null,
    currency: order.currency,
    customerEmail: order.customerEmail,
    accessToken,
    amount: order.balanceDue,
  });
  return url ? { url } : { error: copy.onlinePaymentUnavailable };
}

export async function payOrderAction(
  orderId: string,
  accessToken: string,
): Promise<PayOrderResult> {
  const refusal = await previewRefusal();
  if (refusal) return refusal;
  try {
    const order = await fetchOrderByToken(orderId, accessToken);
    return await payExistingOrder(order, accessToken);
  } catch (err) {
    const copy = await actionCopy();
    return { error: customerMessage(err, copy, copy.checkoutFailed) };
  }
}

export async function payMyOrderAction(
  orderId: string,
): Promise<PayOrderResult> {
  const refusal = await previewRefusal();
  if (refusal) return refusal;
  try {
    const order = await getMyOrder(orderId);
    return await payExistingOrder(order, null);
  } catch (err) {
    const copy = await actionCopy();
    return { error: customerMessage(err, copy, copy.checkoutFailed) };
  }
}
