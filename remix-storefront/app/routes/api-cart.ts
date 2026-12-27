import { data } from "react-router";
import type { Cart, CheckoutOrder } from "../graphql/types";
import { customerMessage } from "../lib/cmssy/api-refusal";
import type { ShopAuth } from "../lib/cmssy/cart-request";
import {
  AddressError,
  parseShippingAddress,
} from "../lib/cmssy/shipping-address";
import { copyFor, type ShopCopy } from "../lib/shop-copy";
import * as cart from "../services/cart";
import {
  clearCartToken,
  shopAuth,
  shopContext,
  type ShopRequest,
} from "../shop/context";
import type { Route } from "./+types/api-cart";

export type CartResult = { cart: Cart } | { error: string };
export type CheckoutResult =
  { order: CheckoutOrder } | { error: string; cart?: Cart | null };

type Body = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  const fields = record(value);
  return Object.keys(fields).length > 0 ? fields : null;
}

function quantity(value: unknown): number {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function shownTotal(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error("checkout: expectedTotal is missing");
  }
  return value;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

async function settle(
  copy: ShopCopy,
  work: Promise<Cart>,
): Promise<CartResult> {
  try {
    return { cart: await work };
  } catch (err) {
    return { error: customerMessage(err, copy, copy.cartActionFailed) };
  }
}

async function setAddress(auth: ShopAuth, value: unknown): Promise<Cart> {
  const address = parseShippingAddress(value);
  if (!address) throw new AddressError(["shippingAddress"]);
  return cart.setShippingAddress(auth, address);
}

async function checkout(
  shop: ShopRequest,
  body: Body,
  copy: ShopCopy,
): Promise<CheckoutResult> {
  try {
    const result = await cart.checkoutOrReview(shopAuth(shop), {
      customerEmail: text(body.customerEmail),
      poNumber: textOrNull(body.poNumber),
      customerNote: textOrNull(body.customerNote),
      customFields: recordOrNull(body.customFields),
      shippingAddress: parseShippingAddress(body.shippingAddress),
      expectedTotal: shownTotal(body.expectedTotal),
    });
    if ("review" in result) {
      return {
        error: result.review ? copy.pricesUpdatedReview : copy.shopNotAnswering,
        cart: result.review,
      };
    }
    clearCartToken(shop);
    return result;
  } catch (err) {
    return { error: customerMessage(err, copy, copy.checkoutFailed) };
  }
}

export function loader() {
  return new Response("Method Not Allowed", {
    status: 405,
    headers: { allow: "POST" },
  });
}

export async function action({ request, context }: Route.ActionArgs) {
  const shop = context.get(shopContext);
  const body = record(await request.json().catch(() => null));
  const copy = copyFor(request.headers.get("x-cmssy-locale"));
  const auth = () => shopAuth(shop);

  switch (body.intent) {
    case "add":
      return settle(
        copy,
        cart.addToCart(auth(), {
          recordId: text(body.recordId),
          quantity: quantity(body.quantity),
          variantSelections: body.variantSelections
            ? (record(body.variantSelections) as Record<string, string>)
            : undefined,
        }),
      );
    case "update":
      return settle(
        copy,
        cart.updateItem(auth(), {
          itemId: text(body.itemId),
          quantity: quantity(body.quantity),
        }),
      );
    case "remove":
      return settle(copy, cart.removeItem(auth(), text(body.itemId)));
    case "clear":
      return settle(copy, cart.clearCart(auth()));
    case "applyDiscount":
      return settle(copy, cart.applyDiscount(auth(), text(body.code)));
    case "removeDiscount":
      return settle(copy, cart.removeDiscount(auth()));
    case "setShipping":
      return settle(
        copy,
        cart.setShippingMethod(auth(), textOrNull(body.shippingMethodId)),
      );
    case "setShippingAddress":
      return settle(copy, setAddress(auth(), body.shippingAddress));
    case "checkout":
      return checkout(shop, body, copy);
    default:
      return data({ error: "Unknown cart intent" }, { status: 400 });
  }
}
