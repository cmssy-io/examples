import { checkoutErrorReason } from "@cmssy/core";
import type { ShippingAddressInput } from "../graphql/generated/graphql";
import type { Cart, CheckoutOrder } from "../graphql/types";
import { cartRequest, type ShopAuth } from "../lib/cmssy/cart-request";
import {
  AddToCartDocument,
  ApplyDiscountDocument,
  CartDocument,
  CheckoutDocument,
  ClearCartDocument,
  RemoveCartItemDocument,
  RemoveDiscountDocument,
  SetShippingAddressDocument,
  SetShippingMethodDocument,
  UpdateCartItemDocument,
} from "../graphql/generated/graphql";

export interface AddToCartInput {
  recordId: string;
  quantity: number;
  variantSelections?: Record<string, string>;
}

export interface UpdateItemInput {
  itemId: string;
  quantity: number;
}

export interface CheckoutInput {
  customerEmail: string;
  poNumber: string | null;
  customerNote: string | null;
  customFields: Record<string, unknown> | null;
  shippingAddress: ShippingAddressInput | null;
  expectedTotal: number;
}

export type CheckoutResult = { order: CheckoutOrder } | { review: Cart | null };

export function getCart(auth: ShopAuth): Promise<Cart | null> {
  return cartRequest(auth, CartDocument, {}).then((data) => data.cart.get);
}

export function addToCart(auth: ShopAuth, input: AddToCartInput): Promise<Cart> {
  return cartRequest(auth, AddToCartDocument, input).then(
    (data) => data.cart.addItem,
  );
}

export function updateItem(
  auth: ShopAuth,
  input: UpdateItemInput,
): Promise<Cart> {
  return cartRequest(auth, UpdateCartItemDocument, input).then(
    (data) => data.cart.updateItem,
  );
}

export function removeItem(auth: ShopAuth, itemId: string): Promise<Cart> {
  return cartRequest(auth, RemoveCartItemDocument, { itemId }).then(
    (data) => data.cart.removeItem,
  );
}

export function clearCart(auth: ShopAuth): Promise<Cart> {
  return cartRequest(auth, ClearCartDocument, {}).then(
    (data) => data.cart.clear,
  );
}

export function applyDiscount(auth: ShopAuth, code: string): Promise<Cart> {
  return cartRequest(auth, ApplyDiscountDocument, { code }).then(
    (data) => data.cart.applyDiscount,
  );
}

export function removeDiscount(auth: ShopAuth): Promise<Cart> {
  return cartRequest(auth, RemoveDiscountDocument, {}).then(
    (data) => data.cart.removeDiscount,
  );
}

export function setShippingMethod(
  auth: ShopAuth,
  shippingMethodId: string | null,
): Promise<Cart> {
  return cartRequest(auth, SetShippingMethodDocument, {
    shippingMethodId,
  }).then((data) => data.cart.setShippingMethod);
}


export function setShippingAddress(
  auth: ShopAuth,
  shippingAddress: ShippingAddressInput | null,
): Promise<Cart> {
  return cartRequest(auth, SetShippingAddressDocument, {
    shippingAddress,
  }).then((data) => data.cart.setShippingAddress);
}

export function checkout(
  auth: ShopAuth,
  input: CheckoutInput,
): Promise<CheckoutOrder> {
  return cartRequest(auth, CheckoutDocument, input).then(
    (data) => data.cart.checkout,
  );
}

const REVIEW_REASONS = new Set([
  "BUYER_CHANGED",
  "CART_REPRICED",
  "TAX_TREATMENT_CHANGED",
]);

export async function checkoutOrReview(
  auth: ShopAuth,
  input: CheckoutInput,
): Promise<CheckoutResult> {
  try {
    return { order: await checkout(auth, input) };
  } catch (err) {
    const reason = checkoutErrorReason(err);
    if (!reason || !REVIEW_REASONS.has(reason)) throw err;
    const { shippingAddress } = input;
    const read =
      reason === "TAX_TREATMENT_CHANGED" && shippingAddress
        ? setShippingAddress(auth, shippingAddress)
        : getCart(auth);
    return {
      review: await read.catch((cause: unknown) => {
        console.error("checkout: the changed cart was not read again", cause);
        return null;
      }),
    };
  }
}
