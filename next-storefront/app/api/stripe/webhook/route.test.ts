import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const constructEventAsync = vi.hoisted(() => vi.fn());
const adminRequest = vi.hoisted(() => vi.fn());

vi.mock("@/cmssy.config", () => ({ cmssy: {} }));
vi.mock("@/lib/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/stripe")>()),
  stripeClient: () => ({ webhooks: { constructEventAsync } }),
  stripeWebhookSecret: () => "test",
}));
vi.mock("@/services/admin", async (original) => ({
  ...(await original<typeof import("@/services/admin")>()),
  adminRequest,
}));

function recorded(paymentStatus: string) {
  return {
    data: {
      order: {
        recordPayment: { id: "o1", paymentStatus, amountPaid: 21, balanceDue: 0 },
      },
    },
    errors: [],
  };
}

function failed(...codes: string[]) {
  return {
    errors: codes.map((code) => ({ message: code, extensions: { code } })),
  };
}

beforeEach(() => {
  constructEventAsync.mockReset();
  adminRequest.mockReset();
  adminRequest.mockResolvedValue(recorded("paid"));
});

afterEach(() => {
  vi.restoreAllMocks();
});

const EUR_21 = { currency: "eur", amount_total: 2100 };

function payment(amount: number) {
  return [
    expect.stringMatching(
      /recordPayment\s*\(\s*input:\s*\$input\s*\)\s*\{[^}]*\bpaymentStatus\b/,
    ),
    { input: { orderId: "o1", amount, reference: "pi_1", provider: "stripe" } },
    "record order payment",
  ];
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
])("records %s %i as %i on the order", async (currency, total, amount) => {
  const response = await deliver({ currency, amount_total: total });
  expect(await response.json()).toEqual({
    received: true,
    handled: true,
    paymentStatus: "paid",
  });
  expect(adminRequest).toHaveBeenCalledTimes(1);
  expect(adminRequest).toHaveBeenCalledWith(...payment(amount));
});

it("records the order's own currency when the buyer paid in another", async () => {
  await deliver({
    currency: "eur",
    amount_total: 1500,
    currency_conversion: { amount_total: 210000, source_currency: "isk" },
  });
  expect(adminRequest).toHaveBeenCalledWith(...payment(2100));
});

it("answers 500 when cmssy is unreachable, then reports the status cmssy returns on redelivery", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  adminRequest.mockRejectedValueOnce(new Error("cmssy down"));
  adminRequest.mockResolvedValueOnce(recorded("refunded"));

  const broken = await deliver(EUR_21);
  expect(
    broken.status,
    "Stripe redelivers only on a non-2xx, so a 200 here loses the payment.",
  ).toBe(500);
  expect(await broken.text()).toBe("Payment not recorded");

  const redelivered = await deliver(EUR_21);
  expect(redelivered.status).toBe(200);
  expect(
    await redelivered.json(),
    "paymentStatus must be the one cmssy returned, not an assumed paid.",
  ).toEqual({ received: true, handled: true, paymentStatus: "refunded" });
  expect(adminRequest).toHaveBeenCalledTimes(2);
  expect(adminRequest).toHaveBeenNthCalledWith(1, ...payment(2100));
  expect(adminRequest).toHaveBeenNthCalledWith(2, ...payment(2100));
});

it.each([
  ["a conflict", failed("CONFLICT")],
  ["a refusal mixed with a conflict", failed("BAD_USER_INPUT", "CONFLICT")],
  ["an answer without the order", { data: { order: {} }, errors: [] }],
])("asks Stripe to retry on %s", async (_, result) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  adminRequest.mockResolvedValueOnce(result);

  const response = await deliver(EUR_21);
  expect(
    response.status,
    "Only an answer made of refusal codes alone is final; anything else must stay retryable.",
  ).toBe(500);
  expect(await response.text()).toBe("Payment not recorded");
});

it.each(["BAD_USER_INPUT", "NOT_FOUND"])(
  "acknowledges a %s refusal without asking Stripe to retry",
  async (code) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    adminRequest.mockResolvedValueOnce({
      errors: [{ message: "Order is canceled", extensions: { code } }],
    });

    const response = await deliver(EUR_21);
    expect(
      response.status,
      "A refusal is final; a non-2xx makes Stripe redeliver what can never succeed.",
    ).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      handled: false,
      refused: "Order is canceled",
    });
    expect(adminRequest).toHaveBeenCalledTimes(1);
  },
);

it.each([
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "payment_intent.succeeded",
])("records nothing for %s even when the session reads paid", async (type) => {
  const response = await deliver(EUR_21, type);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ received: true, handled: false });
  expect(
    adminRequest,
    `${type} reached cmssy; only the event-type allowlist stops a paid session here.`,
  ).not.toHaveBeenCalled();
});

it.each(["unpaid", "no_payment_required"])(
  "records a payment only once the session is paid, not while it is %s",
  async (status) => {
    const pending = await deliver({ ...EUR_21, payment_status: status });
    expect(pending.status).toBe(200);
    expect(await pending.json()).toEqual({ received: true, handled: false });
    expect(
      adminRequest,
      `A ${status} session reached cmssy; only the payment_status guard stops it.`,
    ).not.toHaveBeenCalled();

    const settled = await deliver(
      EUR_21,
      "checkout.session.async_payment_succeeded",
    );
    expect(await settled.json()).toEqual({
      received: true,
      handled: true,
      paymentStatus: "paid",
    });
    expect(adminRequest).toHaveBeenCalledTimes(1);
    expect(adminRequest).toHaveBeenCalledWith(...payment(2100));
  },
);
