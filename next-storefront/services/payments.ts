import Stripe from "stripe";
import { payOnline, stripeClient, toStripeAmount } from "@/lib/stripe";
import { copyFor } from "@/lib/shop-copy";
import { adminRequest, errorText, isRefusal } from "@/services/admin";

export const PAYMENT_PROVIDER = "stripe";

export interface PaymentSessionInput {
  orderId: string;
  orderNumber: number | null;
  currency: string;
  amount: number;
  customerEmail: string;
  confirmationUrl: string;
  /** Null if the buyer lost access. Do not expire a shared session then. */
  stillPayable: () => Promise<boolean | null>;
  locale: string;
}

async function sessionFor(
  stripe: Stripe,
  { orderId, customerEmail }: PaymentSessionInput,
  status: "open" | "expired",
) {
  let after: string | undefined;
  do {
    const page = await stripe.checkout.sessions.list({
      status,
      customer_details: { email: customerEmail },
      limit: 100,
      ...(after ? { starting_after: after } : {}),
    });
    const match = page.data.find(
      (session) => session.metadata?.cmssyOrderId === orderId,
    );
    if (match) return match;
    after = page.has_more ? page.data.at(-1)?.id : undefined;
  } while (after);
  return undefined;
}

async function expireQuietly(stripe: Stripe, sessionId: string) {
  try {
    await stripe.checkout.sessions.expire(sessionId);
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) {
      throw error;
    }
  }
}

export async function createPaymentSession(
  input: PaymentSessionInput,
): Promise<string | null> {
  const stripe = stripeClient();
  if (!stripe || !payOnline() || input.amount <= 0) return null;

  const amount = toStripeAmount(input.amount, input.currency);
  const samePrice = (session: Stripe.Checkout.Session) =>
    session.amount_total === amount &&
    session.currency === input.currency.toLowerCase();
  // A refund or cancellation can land during any Stripe request.
  const checkedUrl = async (session: Stripe.Checkout.Session) => {
    if (!session.url) return null;
    const payable = await input.stillPayable();
    if (payable) return session.url;
    if (payable === false) await stripe.checkout.sessions.expire(session.id);
    return null;
  };
  const existing = await sessionFor(stripe, input, "open");
  let supersedes = "";
  if (existing) {
    if (samePrice(existing) && existing.url) {
      return checkedUrl(existing);
    }
    await expireQuietly(stripe, existing.id);
    supersedes = `-${existing.id}`;
  }

  const copy = copyFor(input.locale);
  const name = input.orderNumber
    ? `${copy.order} #${input.orderNumber}`
    : copy.order;
  const separator = input.confirmationUrl.includes("?") ? "&" : "?";

  const key = `cmssy-order-${input.orderId}-${amount}`;
  const create = (idempotencyKey: string) =>
    stripe.checkout.sessions.create(
      {
        mode: "payment",
        client_reference_id: input.orderId,
        customer_email: input.customerEmail,
        metadata: { cmssyOrderId: input.orderId },
        payment_intent_data: { metadata: { cmssyOrderId: input.orderId } },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: input.currency.toLowerCase(),
              unit_amount: amount,
              product_data: { name },
            },
          },
        ],
        success_url: `${input.confirmationUrl}${separator}paid=1`,
        cancel_url: input.confirmationUrl,
      },
      { idempotencyKey },
    );
  try {
    // Stripe may replay the original create response after a session expires.
    const first = await create(key + supersedes);
    let session = await stripe.checkout.sessions.retrieve(first.id);
    if (session.status === "expired" && (await input.stillPayable())) {
      // Jump past all expired predecessors without replaying each key.
      const last = await sessionFor(stripe, input, "expired");
      const replacement = await create(key + "-" + (last?.id ?? session.id));
      session = await stripe.checkout.sessions.retrieve(replacement.id);
    }
    return session.status === "open" ? checkedUrl(session) : null;
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeIdempotencyError)) throw error;
    const raced = await sessionFor(stripe, input, "open");
    if (raced?.url && samePrice(raced)) return checkedUrl(raced);
    throw error;
  }
}

const RECORD_ORDER_PAYMENT = `
  mutation RecordOrderPayment($input: RecordOrderPaymentInput!) {
    order {
      recordPayment(input: $input) {
        id
        paymentStatus
        amountPaid
        balanceDue
      }
    }
  }
`;

export interface RecordedPayment {
  id: string;
  paymentStatus: string;
  amountPaid: number;
  balanceDue: number;
}

export type RecordPaymentOutcome =
  { recorded: RecordedPayment } | { refused: string };

export async function recordOrderPayment(input: {
  orderId: string;
  amount: number;
  reference: string;
}): Promise<RecordPaymentOutcome> {
  const { data, errors } = await adminRequest<{
    order?: { recordPayment?: RecordedPayment };
  }>(
    RECORD_ORDER_PAYMENT,
    { input: { ...input, provider: PAYMENT_PROVIDER } },
    "record order payment",
  );
  if (errors.length === 0 && data?.order?.recordPayment) {
    return { recorded: data.order.recordPayment };
  }
  if (isRefusal(errors)) return { refused: errorText(errors) };
  throw new Error(`cmssy: record order payment error - ${errorText(errors)}`);
}
