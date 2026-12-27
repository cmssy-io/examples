import { ActionError, defineAction } from "astro:actions";
import { z } from "astro/zod";
import { customerMessage } from "../lib/cmssy/api-refusal";
import { copyFor, type ShopCopy } from "../lib/shop-copy";
import * as cartService from "../services/cart";
import { clearCartToken, shopAuth, type ShopRequest } from "../shop/context";

const optionalText = z.string().nullable().default(null);

const shippingAddress = z.object({
  name: z.string(),
  company: optionalText,
  line1: z.string(),
  line2: optionalText,
  postalCode: z.string(),
  city: z.string(),
  region: optionalText,
  country: z.string(),
  phone: optionalText,
  vatId: optionalText,
});

const customFields = z
  .record(z.string(), z.unknown())
  .nullable()
  .default(null);

const quantity = z.number().int().positive().default(1);

function refused(
  err: unknown,
  locale: string,
  fallback: keyof ShopCopy,
): ActionError {
  const copy = copyFor(locale);
  return new ActionError({
    code: "BAD_REQUEST",
    message: customerMessage(err, copy, copy[fallback]),
  });
}

async function settle<T>(
  locale: string,
  work: Promise<T>,
  fallback: keyof ShopCopy = "cartActionFailed",
): Promise<T> {
  try {
    return await work;
  } catch (err) {
    throw refused(err, locale, fallback);
  }
}

const cart = {
  add: defineAction({
    input: z.object({
      locale: z.string(),
      recordId: z.string(),
      quantity,
      variantSelections: z.record(z.string(), z.string()).optional(),
    }),
    handler: ({ locale, ...input }, { locals }) =>
      settle(locale, cartService.addToCart(shopAuth(locals.shop), input)),
  }),
  update: defineAction({
    input: z.object({ locale: z.string(), itemId: z.string(), quantity }),
    handler: ({ locale, ...input }, { locals }) =>
      settle(locale, cartService.updateItem(shopAuth(locals.shop), input)),
  }),
  remove: defineAction({
    input: z.object({ locale: z.string(), itemId: z.string() }),
    handler: ({ locale, itemId }, { locals }) =>
      settle(locale, cartService.removeItem(shopAuth(locals.shop), itemId)),
  }),
  clear: defineAction({
    input: z.object({ locale: z.string() }),
    handler: ({ locale }, { locals }) =>
      settle(locale, cartService.clearCart(shopAuth(locals.shop))),
  }),
  applyDiscount: defineAction({
    input: z.object({ locale: z.string(), code: z.string() }),
    handler: ({ locale, code }, { locals }) =>
      settle(locale, cartService.applyDiscount(shopAuth(locals.shop), code)),
  }),
  removeDiscount: defineAction({
    input: z.object({ locale: z.string() }),
    handler: ({ locale }, { locals }) =>
      settle(locale, cartService.removeDiscount(shopAuth(locals.shop))),
  }),
  setShipping: defineAction({
    input: z.object({ locale: z.string(), shippingMethodId: optionalText }),
    handler: ({ locale, shippingMethodId }, { locals }) =>
      settle(
        locale,
        cartService.setShippingMethod(shopAuth(locals.shop), shippingMethodId),
      ),
  }),
  setShippingAddress: defineAction({
    input: z.object({ locale: z.string(), shippingAddress }),
    handler: ({ locale, shippingAddress }, { locals }) =>
      settle(
        locale,
        cartService.setShippingAddress(shopAuth(locals.shop), shippingAddress),
      ),
  }),
  checkout: defineAction({
    input: z.object({
      locale: z.string(),
      customerEmail: z.string(),
      poNumber: optionalText,
      customerNote: optionalText,
      customFields,
      shippingAddress: shippingAddress.nullable().default(null),
      expectedTotal: z.number().int(),
    }),
    handler: async ({ locale, ...input }, { locals }) => {
      const shop: ShopRequest = locals.shop;
      const result = await settle(
        locale,
        cartService.checkoutOrReview(shopAuth(shop), input),
        "checkoutFailed",
      );
      if ("review" in result) {
        const copy = copyFor(locale);
        return {
          error: result.review
            ? copy.pricesUpdatedReview
            : copy.shopNotAnswering,
          cart: result.review,
        };
      }
      clearCartToken(shop);
      return result;
    },
  }),
};

export const server = { cart };
