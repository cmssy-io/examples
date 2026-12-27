"use server";
import { maxTotal } from "./catalog";
import { draftMode } from "next/headers";
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { createCmssyClient } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";

type Line = { id: string; quantity: number };
type Basket = {
  totalGross: number;
  currency: string;
  items: { recordId: string; quantity: number }[];
};
type Attempt = { session: string; key: string };
export async function order(
  lines: Line[],
  email: string,
  expected: number,
  attempt?: Attempt,
) {
  if (
    !cmssy ||
    process.env.CMSSY_ENABLE_ORDERS !== "true" ||
    (await draftMode()).isEnabled ||
    (await (await import("@cmssy/next/server")).isCmssyEditMode())
  )
    return {
      error: "Live orders are disabled. Contact the store to arrange pickup.",
    };
  if (
    (attempt !== undefined &&
      (!attempt ||
        typeof attempt.session !== "string" ||
        !/^[a-zA-Z0-9_-]{43}$/.test(attempt.session) ||
        typeof attempt.key !== "string" ||
        !/^[a-zA-Z0-9_-]{43}$/.test(attempt.key))) ||
    !Array.isArray(lines) ||
    !lines.length ||
    lines.length > 12 ||
    lines.some(
      (l) =>
        !l ||
        typeof l.id !== "string" ||
        !/^[a-f0-9]{24}$/i.test(l.id) ||
        !Number.isInteger(l.quantity) ||
        l.quantity < 1 ||
        l.quantity > 20,
    ) ||
    new Set(lines.map((l) => l.id.toLowerCase())).size !== lines.length ||
    !Number.isSafeInteger(expected) ||
    expected < 1 ||
    expected > maxTotal ||
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )
    return { error: "Check your email and product selection." };
  const client = createCmssyClient(cmssy);
  const session = attempt?.session ?? randomBytes(32).toString("base64url");
  try {
    const workspaceId = await client.resolveWorkspaceId();
    // Bind the guest session to the exact verified quote. Never trust a client-supplied retry.
    const key = createHmac("sha256", cmssy.draftSecret)
      .update(
        JSON.stringify([
          "forma-pickup-v1",
          workspaceId,
          session,
          email,
          expected,
          lines.map((line) => line.id + ":" + line.quantity).sort(),
        ]),
      )
      .digest("base64url");
    if (attempt && !timingSafeEqual(Buffer.from(key), Buffer.from(attempt.key)))
      return {
        error:
          "Retry the original bag with the same email, or contact the store.",
      };
    const options = {
      public: true,
      retry: false as const,
      headers: {
        "x-workspace-id": workspaceId,
        "x-cart-session": session,
      },
    };
    // A replay must reach checkout on the original guest session without adding items again.
    if (!attempt) {
      let cart: Basket | undefined;
      for (const line of lines) {
        const data = await client.query<{ cart: { addItem: Basket } }>(
          "mutation AddToCart($input:AddToCartInput!){cart{addItem(input:$input){totalGross currency items{recordId quantity}}}}",
          {
            input: { workspaceId, recordId: line.id, quantity: line.quantity },
          },
          options,
        );
        cart = data.cart.addItem;
      }
      if (
        !cart ||
        cart.currency !== "EUR" ||
        cart.totalGross !== expected ||
        cart.items.length !== lines.length ||
        !lines.every((l) =>
          cart?.items.some(
            (i) => i.recordId === l.id && i.quantity === l.quantity,
          ),
        )
      )
        return {
          error:
            "Prices or availability changed. Refresh the collection before ordering.",
        };
      return { prepared: { session, key } };
    }
    const result = await client.query<{
      cart: { checkout: { id: string; orderNumber: number | null } };
    }>(
      "mutation Checkout($input:CheckoutInput!){cart{checkout(input:$input){id orderNumber}}}",
      {
        input: {
          workspaceId,
          customerEmail: email,
          expectedTotal: expected,
          idempotencyKey: attempt.key,
        },
      },
      options,
    );
    return {
      number: String(
        result.cart.checkout.orderNumber ?? result.cart.checkout.id,
      ),
    };
  } catch {
    return {
      error: attempt
        ? "Order status unknown. Retry with the same email to retrieve your order, or contact the store."
        : "Could not create your basket. Check availability and try again.",
    };
  }
}
