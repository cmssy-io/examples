import Stripe from "stripe";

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
