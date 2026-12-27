"use server";
import { randomBytes } from "node:crypto";
import { createCmssyClient } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";

type Line = { id: string; quantity: number };
type Basket = {
  totalGross: number;
  currency: string;
  items: { recordId: string; quantity: number }[];
};
export async function order(lines: Line[], email: string, expected: number) {
  if (!cmssy || process.env.CMSSY_ENABLE_ORDERS !== "true")
    return {
      error: "Live orders are disabled. Contact the store to arrange pickup.",
    };
  if (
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
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  )
    return { error: "Check your email and product selection." };
  const client = createCmssyClient(cmssy);
  let placing = false;
  try {
    const workspaceId = await client.resolveWorkspaceId();
    const options = {
      public: true,
      retry: false as const,
      headers: {
        "x-workspace-id": workspaceId,
        "x-cart-session": randomBytes(32).toString("base64url"),
      },
    };
    let cart: Basket | undefined;
    for (const line of lines) {
      const data = await client.query<{ cart: { addItem: Basket } }>(
        "mutation AddToCart($input:AddToCartInput!){cart{addItem(input:$input){totalGross currency items{recordId quantity}}}}",
        { input: { workspaceId, recordId: line.id, quantity: line.quantity } },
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
    placing = true;
    const result = await client.query<{
      cart: { checkout: { id: string; orderNumber: number | null } };
    }>(
      "mutation Checkout($input:CheckoutInput!){cart{checkout(input:$input){id orderNumber}}}",
      { input: { workspaceId, customerEmail: email, expectedTotal: expected } },
      options,
    );
    return {
      number: String(
        result.cart.checkout.orderNumber ?? result.cart.checkout.id,
      ),
    };
  } catch {
    return {
      error: placing
        ? "Order status unknown. Check with the store before trying again."
        : "Could not create your basket. Check availability and try again.",
    };
  }
}
