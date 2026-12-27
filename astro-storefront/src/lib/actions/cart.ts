import { actions } from "astro:actions";
import type { ShippingAddressInput } from "../../graphql/generated/graphql";
import type { Cart, CheckoutOrder } from "../../graphql/types";
import { unwrap } from "./unwrap";

export interface CheckoutInput {
  customerEmail: string;
  poNumber: string | null;
  customerNote: string | null;
  customFields: Record<string, unknown> | null;
  shippingAddress: ShippingAddressInput | null;
  expectedTotal: number;
}

export interface CheckoutOutcome {
  order: CheckoutOrder;
}

export type CheckoutResult =
  CheckoutOutcome | { error: string; cart: Cart | null };

export function addItemAction(input: {
  recordId: string;
  quantity: number;
  variantSelections?: Record<string, string>;
}): Promise<Cart> {
  return actions.cart
    .add({ locale: document.documentElement.lang, ...input })
    .then(unwrap);
}

export function updateItemAction(input: {
  itemId: string;
  quantity: number;
}): Promise<Cart> {
  return actions.cart
    .update({ locale: document.documentElement.lang, ...input })
    .then(unwrap);
}

export function removeItemAction(itemId: string): Promise<Cart> {
  return actions.cart
    .remove({ locale: document.documentElement.lang, itemId })
    .then(unwrap);
}

export function clearCartAction(): Promise<Cart> {
  return actions.cart
    .clear({ locale: document.documentElement.lang })
    .then(unwrap);
}

export function applyDiscountAction(code: string): Promise<Cart> {
  return actions.cart
    .applyDiscount({ locale: document.documentElement.lang, code })
    .then(unwrap);
}

export function removeDiscountAction(): Promise<Cart> {
  return actions.cart
    .removeDiscount({ locale: document.documentElement.lang })
    .then(unwrap);
}

export function setShippingAction(
  shippingMethodId: string | null,
): Promise<Cart> {
  return actions.cart
    .setShipping({ locale: document.documentElement.lang, shippingMethodId })
    .then(unwrap);
}

export function setShippingAddressAction(
  shippingAddress: ShippingAddressInput,
): Promise<Cart> {
  return actions.cart
    .setShippingAddress({
      locale: document.documentElement.lang,
      shippingAddress,
    })
    .then(unwrap);
}

export function checkoutAction(input: CheckoutInput): Promise<CheckoutResult> {
  return actions.cart
    .checkout({ locale: document.documentElement.lang, ...input })
    .then(unwrap);
}
