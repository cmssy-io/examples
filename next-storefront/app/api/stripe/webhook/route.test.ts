import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "./route";

const constructEventAsync = vi.hoisted(() => vi.fn());
const adminRequest = vi.hoisted(() => vi.fn());
const retrieveIntent = vi.hoisted(() => vi.fn());
const updateRefund = vi.hoisted(() => vi.fn());
const retrieveRefund = vi.hoisted(() => vi.fn());

vi.mock("@/cmssy.config", () => ({ cmssy: {} }));
vi.mock("@/lib/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/stripe")>()),
  stripeClient: () => ({
    webhooks: { constructEventAsync },
    paymentIntents: { retrieve: retrieveIntent },
    refunds: { update: updateRefund, retrieve: retrieveRefund },
  }),
  stripeWebhookSecret: () => "test",
}));
vi.mock("@/services/admin", async (original) => ({
  ...(await original<typeof import("@/services/admin")>()),
  adminRequest,
}));

const FRESH_REFUND = {
  id: "re_1",
  amount: 1500,
  status: "succeeded",
  metadata: {},
};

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
  retrieveIntent.mockReset();
  retrieveIntent.mockResolvedValue({
    currency: "eur",
    amount_received: 2100,
    metadata: { cmssyOrderId: "o1" },
  });
  updateRefund.mockReset();
  updateRefund.mockResolvedValue({ id: "re_1" });
  retrieveRefund.mockReset();
  retrieveRefund.mockResolvedValue(FRESH_REFUND);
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

const REFUND_MUTATION = /\brefund\s*\(\s*input:/;
const ORDER_PAYMENTS_READ =
  /get\s*\(\s*id:\s*\$id\s*\)\s*\{[^}]*\bcurrency\b[^}]*\brefundedAmount\s+refundReferences\s+payments\s*\{\s*provider\s+reference\s*\}/;
const OWN_PAYMENT = { provider: "stripe", reference: "pi_1" };
const OTHER_THEN_OWN = [{ provider: "stripe", reference: "pi_2" }, OWN_PAYMENT];
const REFUND_15 = {
  id: "re_1",
  amount: 1500,
  currency: "eur",
  status: "succeeded",
  metadata: {},
};

function orderHolds(
  payments: object[],
  refundAnswer: object,
  recorded: { refundedAmount: number; refundReferences: string[] } = {
    refundedAmount: 0,
    refundReferences: [],
  },
) {
  adminRequest.mockImplementation(async (query: string) =>
    REFUND_MUTATION.test(query)
      ? refundAnswer
      : {
          data: {
            order: {
              get: {
                id: "o1",
                currency: "EUR",
                ...recorded,
                payments,
              },
            },
          },
          errors: [],
        },
  );
}

function refundMutations() {
  return adminRequest.mock.calls.filter(([query]) =>
    REFUND_MUTATION.test(query),
  );
}

const REFUNDED = {
  data: {
    order: {
      refund: { paymentStatus: "partially_refunded", refundedAmount: 1500 },
    },
  },
  errors: [],
};

it.each([
  ["no payment yet", []],
  ["only another Stripe payment", [{ provider: "stripe", reference: "pi_2" }]],
  [
    "the same reference from another provider",
    [{ provider: "paypal", reference: "pi_1" }],
  ],
  [
    "its provider and its reference on separate payments",
    [
      { provider: "stripe", reference: "pi_2" },
      { provider: "paypal", reference: "pi_1" },
    ],
  ],
])(
  "keeps a refund retryable on every delivery while the order holds %s",
  async (_, payments) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    orderHolds(payments, REFUNDED);

    for (const attempt of ["first", "repeat"]) {
      const response = await deliver(REFUND_15, "refund.updated");
      expect(
        response.status,
        `A 2xx on the ${attempt} delivery drops a refund whose payment the order does not hold.`,
      ).toBe(500);
      expect(await response.text()).toBe("Refund not recorded");
    }
    expect(retrieveIntent).toHaveBeenCalledWith("pi_1");
    expect(
      adminRequest,
      "The order read must carry currency, refundedAmount, refundReferences and payments { provider reference } to tie the refund to its payment.",
    ).toHaveBeenCalledWith(
      expect.stringMatching(ORDER_PAYMENTS_READ),
      { id: "o1" },
      expect.any(String),
    );
    expect(
      refundMutations(),
      "order.refund sent for a payment the order does not hold.",
    ).toEqual([]);
    expect(
      updateRefund,
      "A tag on an unrecorded refund makes every redelivery skip it.",
    ).not.toHaveBeenCalled();
  },
);

const RECORD_RE_1 = [
  expect.any(String),
  { input: { orderId: "o1", amount: 1500, reference: "re_1" } },
  expect.any(String),
];

it.each(["refund.created", "refund.updated"])(
  "records a settled %s once the order holds its payment",
  async (type) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    orderHolds([], REFUNDED);
    expect((await deliver(REFUND_15, type)).status).toBe(500);

    orderHolds(OTHER_THEN_OWN, REFUNDED);
    const response = await deliver(REFUND_15, type);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      handled: true,
      paymentStatus: "partially_refunded",
    });
    expect(
      retrieveRefund,
      "Only a fresh read shows a refund that failed after the event snapshot succeeded.",
    ).toHaveBeenLastCalledWith("re_1");
    expect(refundMutations()).toEqual([RECORD_RE_1]);
    expect(updateRefund).toHaveBeenCalledTimes(1);
    expect(updateRefund).toHaveBeenCalledWith("re_1", {
      metadata: { recordedIn: "cmssy" },
    });
    expect(
      updateRefund.mock.invocationCallOrder[0],
      "A refund tagged before cmssy records it is skipped forever if the mutation fails.",
    ).toBeGreaterThan(adminRequest.mock.invocationCallOrder.at(-1) ?? Infinity);
  },
);

it.each([
  ["has since failed", [OWN_PAYMENT], { status: "failed" }, 0],
  ["failed before its payment was recorded", [], { status: "failed" }, 0],
  ["was started in cmssy", [OWN_PAYMENT], { metadata: { origin: "cmssy" } }, 0],
  [
    "is already recorded in cmssy",
    [OWN_PAYMENT],
    { metadata: { recordedIn: "cmssy" } },
    0,
  ],
  [
    "failed after cmssy recorded it",
    [OWN_PAYMENT],
    { status: "failed", metadata: { recordedIn: "cmssy" } },
    1,
  ],
])(
  "skips a succeeded event whose refund %s on Stripe",
  async (_, payments, fresh, warnings) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    orderHolds(payments, REFUNDED);
    retrieveRefund.mockResolvedValue({ ...FRESH_REFUND, ...fresh });

    const response = await deliver(REFUND_15, "refund.updated");
    expect(
      response.status,
      "A non-2xx makes Stripe redeliver for days a stale event that can never record.",
    ).toBe(200);
    expect(await response.json()).toEqual({
      received: true,
      handled: false,
      skipped: expect.any(String),
    });
    expect(retrieveRefund).toHaveBeenCalledWith("re_1");
    expect(
      refundMutations(),
      "order.refund sent from a stale succeeded snapshot takes money off the order for a refund Stripe no longer holds or cmssy already counts.",
    ).toEqual([]);
    expect(updateRefund).not.toHaveBeenCalled();
    expect(
      warn,
      "Only a tagged refund that failed is counted by the order and needs a warning.",
    ).toHaveBeenCalledTimes(warnings);
  },
);

it("asks Stripe to retry when the current refund cannot be read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  orderHolds([OWN_PAYMENT], REFUNDED);
  retrieveRefund.mockRejectedValueOnce(new Error("stripe down"));

  const response = await deliver(REFUND_15, "refund.updated");
  expect(
    response.status,
    "A 2xx drops the unread refund, and recording it unread trusts a stale snapshot.",
  ).toBe(500);
  expect(await response.text()).toBe("Refund not recorded");
  expect(refundMutations()).toEqual([]);
  expect(updateRefund).not.toHaveBeenCalled();
});

it("asks Stripe to retry when the tag fails, then submits the same refund again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  orderHolds(OTHER_THEN_OWN, REFUNDED);
  updateRefund.mockRejectedValueOnce(new Error("stripe down"));

  const untagged = await deliver(REFUND_15, "refund.updated");
  expect(
    untagged.status,
    "A 2xx leaves the refund untagged, so refundOnStripe stops counting it if it later fails.",
  ).toBe(500);
  expect(await untagged.text()).toBe("Refund not recorded");

  orderHolds(OTHER_THEN_OWN, REFUNDED, {
    refundedAmount: 1500,
    refundReferences: ["re_1"],
  });
  const retried = await deliver(REFUND_15, "refund.updated");
  expect(retried.status).toBe(200);
  expect(
    refundMutations(),
    "cmssy dedupes on the reference, so a retry carrying a new one refunds twice.",
  ).toEqual([RECORD_RE_1, RECORD_RE_1]);
  expect(updateRefund).toHaveBeenCalledTimes(2);
  expect(updateRefund).toHaveBeenLastCalledWith("re_1", {
    metadata: { recordedIn: "cmssy" },
  });
});

it("acknowledges a refund cmssy refuses for an order that holds its payment", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  orderHolds([OWN_PAYMENT], failed("BAD_USER_INPUT"));

  const response = await deliver(REFUND_15, "refund.updated");
  expect(
    response.status,
    "A non-2xx on a final refusal makes Stripe redeliver what can never succeed.",
  ).toBe(200);
  expect(await response.json()).toEqual({
    received: true,
    handled: false,
    refused: "BAD_USER_INPUT",
  });
  expect(refundMutations()).toHaveLength(1);
  expect(
    updateRefund,
    "refundOnStripe counts a refused refund tagged recordedIn as held.",
  ).not.toHaveBeenCalled();
});
