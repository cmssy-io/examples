import type Stripe from "stripe";
import { NextResponse } from "next/server";
import {
  fromStripeAmount,
  stripeClient,
  stripeWebhookSecret,
} from "@/lib/stripe";
import { recordOrderPayment } from "@/services/payments";
import { recordStripeRefund, refundFromStripe } from "@/services/refunds";

const PAID_EVENTS = new Set<Stripe.Event.Type>([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

const REFUND_EVENTS = new Set<Stripe.Event.Type>([
  "refund.created",
  "refund.updated",
]);

async function handleRefund(refund: Stripe.Refund) {
  try {
    const outcome = await recordStripeRefund(refundFromStripe(refund));
    if ("recorded" in outcome) {
      return NextResponse.json({
        received: true,
        handled: true,
        paymentStatus: outcome.recorded.paymentStatus,
      });
    }
    if ("refused" in outcome) {
      console.warn("stripe webhook: cmssy refused the refund", outcome.refused);
    }
    return NextResponse.json({ received: true, handled: false, ...outcome });
  } catch (error) {
    console.error("stripe webhook: refund not recorded on cmssy", error);
    return new Response("Refund not recorded", { status: 500 });
  }
}

export async function POST(request: Request) {
  const stripe = stripeClient();
  const secret = stripeWebhookSecret();
  if (!stripe || !secret) {
    return new Response("Stripe is not configured", { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing Stripe-Signature header", { status: 400 });
  }

  const payload = await request.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      payload,
      signature,
      secret,
    );
  } catch {
    return new Response("Invalid Stripe signature", { status: 400 });
  }

  if (REFUND_EVENTS.has(event.type)) {
    return handleRefund(event.data.object as Stripe.Refund);
  }
  if (!PAID_EVENTS.has(event.type)) {
    return NextResponse.json({ received: true, handled: false });
  }

  const session = event.data.object as Stripe.Checkout.Session;
  const orderId = session.metadata?.cmssyOrderId;
  const total =
    session.currency_conversion?.amount_total ?? session.amount_total;
  const currency =
    session.currency_conversion?.source_currency ?? session.currency;
  if (
    session.payment_status !== "paid" ||
    !orderId ||
    total === null ||
    !currency
  ) {
    return NextResponse.json({ received: true, handled: false });
  }

  const reference =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : (session.payment_intent?.id ?? session.id);

  try {
    const outcome = await recordOrderPayment({
      orderId,
      amount: fromStripeAmount(total, currency),
      reference,
    });
    if ("refused" in outcome) {
      console.warn("stripe webhook: cmssy refused the payment", outcome.refused);
      return NextResponse.json({
        received: true,
        handled: false,
        refused: outcome.refused,
      });
    }
    return NextResponse.json({
      received: true,
      handled: true,
      paymentStatus: outcome.recorded.paymentStatus,
    });
  } catch (error) {
    console.error("stripe webhook: payment not recorded on cmssy", error);
    return new Response("Payment not recorded", { status: 500 });
  }
}
