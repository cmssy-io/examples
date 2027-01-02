import Stripe from "stripe";
import type { PublicOrder } from "@/graphql/types";

let client: Stripe | null = null;

export function stripeClient(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  client ??= new Stripe(key);
  return client;
}

export function stripeWebhookSecret(): string | null {
  return process.env.STRIPE_WEBHOOK_SECRET || null;
}

export function payOnline(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
    process.env.STRIPE_WEBHOOK_SECRET &&
    process.env.CMSSY_API_TOKEN,
  );
}

// External reservations require authorization and capture, not recordPayment.
type PaymentOrder = Pick<
  PublicOrder,
  "state" | "balanceDue" | "paymentStatus" | "payment" | "reservation"
>;
export function acceptsPayment(order: PaymentOrder) {
  return (
    order.reservation === null &&
    order.payment.allowed &&
    (order.paymentStatus === "unpaid" ||
      order.paymentStatus === "partially_paid")
  );
}

// Returning from checkout can prompt a status check, never prove payment.
export function paymentAction(
  order: PaymentOrder,
  online: boolean,
  redirectFlag?: string | string[],
): "pay" | "check" | null {
  if (
    !online ||
    order.balanceDue <= 0 ||
    order.state === "canceled" ||
    !acceptsPayment(order)
  )
    return null;
  const returned = Array.isArray(redirectFlag)
    ? redirectFlag.includes("1")
    : redirectFlag === "1";
  return returned ? "check" : "pay";
}

const HUNDREDTHS_ONLY_ON_STRIPE = new Set(["ISK", "UGX"]);

function stripeFactor(currency: string): number {
  return HUNDREDTHS_ONLY_ON_STRIPE.has(currency.toUpperCase()) ? 100 : 1;
}

export function toStripeAmount(minorUnits: number, currency: string): number {
  return minorUnits * stripeFactor(currency);
}

export function fromStripeAmount(amount: number, currency: string): number {
  return Math.round(amount / stripeFactor(currency));
}
