import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const constructEventAsync = vi.hoisted(() => vi.fn());
const recordOrderPayment = vi.hoisted(() => vi.fn());

vi.mock("@/cmssy.config", () => ({ cmssy: {} }));
vi.mock("@/lib/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/stripe")>()),
  stripeClient: () => ({ webhooks: { constructEventAsync } }),
  stripeWebhookSecret: () => "test",
}));
vi.mock("@/services/payments", () => ({ recordOrderPayment }));

beforeEach(() => {
  vi.clearAllMocks();
  recordOrderPayment.mockResolvedValue({
    recorded: { paymentStatus: "paid" },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const EUR_21 = { currency: "eur", amount_total: 2100 };
const PAYMENT = { orderId: "o1", amount: 2100, reference: "pi_1" };

async function paid(session: object) {
  return (await deliver(session)).json();
}

function deliver(session: object, type = "checkout.session.completed") {
  constructEventAsync.mockResolvedValue({
    type,
    data: {
      object: {
        id: "cs_1",
        payment_status: "paid",
        payment_intent: "pi_1",
        metadata: { cmssyOrderId: "o1" },
        ...session,
      },
    },
  });
  return POST(
    new Request("https://shop.example.com/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "test" },
      body: "{}",
    }),
  );
}

it.each([
  ["eur", 2100, 2100],
  ["isk", 210000, 2100],
])("records %s %i as %i on the order", async (currency, total, recorded) => {
  expect(await paid({ currency, amount_total: total })).toMatchObject({
    handled: true,
  });
  expect(recordOrderPayment).toHaveBeenCalledWith({
    orderId: "o1",
    amount: recorded,
    reference: "pi_1",
  });
});

it("records the order's own currency when the buyer paid in another", async () => {
  await paid({
    currency: "eur",
    amount_total: 1500,
    currency_conversion: { amount_total: 210000, source_currency: "isk" },
  });
  expect(recordOrderPayment).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 2100 }),
  );
});

it("answers 500 when the cmssy write breaks, then records the redelivery under the same payment reference", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  recordOrderPayment.mockRejectedValueOnce(new Error("cmssy down"));

  const broken = await deliver(EUR_21);
  expect(
    broken.status,
    "A failed cmssy write was acknowledged. Stripe only redelivers on a non-2xx, so a 200 here loses the payment for good.",
  ).toBe(500);
  expect(await broken.text()).toBe("Payment not recorded");
  expect(recordOrderPayment).toHaveBeenCalledTimes(1);

  const redelivered = await deliver(EUR_21);
  expect(redelivered.status).toBe(200);
  expect(await redelivered.json()).toEqual({
    received: true,
    handled: true,
    paymentStatus: "paid",
  });
  expect(recordOrderPayment).toHaveBeenCalledTimes(2);
  expect(recordOrderPayment).toHaveBeenNthCalledWith(1, PAYMENT);
  expect(recordOrderPayment).toHaveBeenNthCalledWith(2, PAYMENT);
});

it("acknowledges a payment cmssy refuses without asking Stripe to retry", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  recordOrderPayment.mockResolvedValueOnce({ refused: "Order is canceled" });

  const response = await deliver(EUR_21);
  expect(
    response.status,
    "A refusal is cmssy's final answer. A non-2xx makes Stripe redeliver it for days and it can never succeed.",
  ).toBe(200);
  expect(await response.json()).toEqual({
    received: true,
    handled: false,
    refused: "Order is canceled",
  });
  expect(recordOrderPayment).toHaveBeenCalledTimes(1);
  expect(recordOrderPayment).toHaveBeenCalledWith(PAYMENT);
});

it.each([
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "payment_intent.succeeded",
])("records nothing for %s even when the session reads paid", async (type) => {
  const response = await deliver(EUR_21, type);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ received: true, handled: false });
  expect(
    recordOrderPayment,
    `${type} reached cmssy. The session here is paid, so only the event-type allowlist can refuse it - an event outside PAID_EVENTS must never record money.`,
  ).not.toHaveBeenCalled();
});

it.each(["unpaid", "no_payment_required"])(
  "records a payment only once the session is paid, not while it is %s",
  async (status) => {
    const pending = await deliver({ ...EUR_21, payment_status: status });
    expect(pending.status).toBe(200);
    expect(await pending.json()).toEqual({ received: true, handled: false });
    expect(
      recordOrderPayment,
      `checkout.session.completed with payment_status ${status} reached cmssy. The event type is allowed, so only the payment_status guard stands between an unsettled session and a paid order.`,
    ).not.toHaveBeenCalled();

    const settled = await deliver(
      EUR_21,
      "checkout.session.async_payment_succeeded",
    );
    expect(settled.status).toBe(200);
    expect(await settled.json()).toEqual({
      received: true,
      handled: true,
      paymentStatus: "paid",
    });
    expect(
      recordOrderPayment,
      "async_payment_succeeded must record exactly once - zero means delayed methods never mark the order paid, two means the completed event was counted as well.",
    ).toHaveBeenCalledTimes(1);
    expect(recordOrderPayment).toHaveBeenCalledWith(PAYMENT);
  },
);
