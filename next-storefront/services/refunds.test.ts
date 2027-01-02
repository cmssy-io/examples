import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminResult } from "./admin";
import {
  recordStripeRefund,
  refundFromStripe,
  refundOnStripe,
  type RefundDeps,
  type StripeRefundEvent,
} from "./refunds";

vi.mock("@/cmssy.config", () => ({ cmssy: {} }));

interface FakeRefund {
  amount: number;
  status: string;
  metadata?: Record<string, string>;
}

interface FakeIntent {
  currency?: string;
  amount_received?: number;
  metadata?: Record<string, string>;
}

function fakeStripe(
  refundsByIntent: Record<string, FakeRefund[]> = {},
  intents: Record<string, FakeIntent> = {},
  pageSize = 100,
) {
  return {
    paymentIntents: {
      retrieve: vi.fn(async (id: string) => ({
        currency: "eur",
        amount_received: 5000,
        metadata: { cmssyOrderId: "o1" },
        ...intents[id],
      })),
    },
    refunds: {
      list: vi.fn(
        async ({
          payment_intent,
          starting_after,
        }: {
          payment_intent: string;
          starting_after?: string;
        }) => {
          const all = (refundsByIntent[payment_intent] ?? []).map((r, i) => ({
            id: `re_${i}`,
            ...r,
          }));
          const from = starting_after
            ? all.findIndex((r) => r.id === starting_after) + 1
            : 0;
          return {
            data: all.slice(from, from + pageSize),
            has_more: from + pageSize < all.length,
          };
        },
      ),
      retrieve: vi.fn(async (id: string) => ({
        id,
        amount: 1500,
        status: "succeeded",
        metadata: {} as Record<string, string>,
      })),
      update: vi.fn(async (id: string) => ({
        id,
        amount: 0,
        status: "succeeded",
      })),
      create: vi.fn(async (params: { amount: number }) => ({
        id: "re_new",
        amount: params.amount,
        status: "succeeded",
      })),
    },
  };
}

function deps(
  stripe: ReturnType<typeof fakeStripe> | null,
  results: AdminResult<unknown>[],
): RefundDeps & { request: ReturnType<typeof vi.fn> } {
  const request = vi.fn();
  for (const result of results) request.mockResolvedValueOnce(result);
  return { stripe, request } as RefundDeps & {
    request: ReturnType<typeof vi.fn>;
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

const REFUND: StripeRefundEvent = {
  id: "re_1",
  amount: 1500,
  currency: "eur",
  status: "succeeded",
  paymentIntent: "pi_1",
  metadata: {},
};

const EUR_ORDER: AdminResult<unknown> = {
  data: {
    order: {
      get: {
        id: "o1",
        currency: "EUR",
        refundedAmount: 0,
        refundReferences: [],
        payments: [{ provider: "stripe", reference: "pi_1" }],
      },
    },
  },
  errors: [],
};

describe("recordStripeRefund", () => {
  it("records a settled Stripe refund on the order its payment belongs to", async () => {
    const stripe = fakeStripe();
    const d = deps(stripe, [
      EUR_ORDER,
      {
        data: {
          order: {
            refund: {
              paymentStatus: "partially_refunded",
              refundedAmount: 1500,
            },
          },
        },
        errors: [],
      },
    ]);

    const outcome = await recordStripeRefund(REFUND, d);

    expect(outcome).toEqual({
      recorded: { paymentStatus: "partially_refunded", refundedAmount: 1500 },
    });
    expect(stripe.paymentIntents.retrieve).toHaveBeenCalledWith("pi_1");
    expect(stripe.refunds.update).toHaveBeenCalledWith("re_1", {
      metadata: { recordedIn: "cmssy" },
    });
    expect(d.request).toHaveBeenLastCalledWith(
      expect.stringContaining("refund(input: $input)"),
      { input: { orderId: "o1", amount: 1500, reference: "re_1" } },
      "record the refund",
    );
  });

  it("leaves a refund cmssy started to cmssy", async () => {
    const d = deps(fakeStripe(), []);

    const outcome = await recordStripeRefund(
      { ...REFUND, metadata: { origin: "cmssy" } },
      d,
    );

    expect(outcome).toEqual({ skipped: "refund started in cmssy" });
    expect(d.request).not.toHaveBeenCalled();
  });

  it("leaves a refund it already recorded alone, so tagging it does not loop", async () => {
    const stripe = fakeStripe();
    const d = deps(stripe, []);

    expect(
      await recordStripeRefund(
        { ...REFUND, metadata: { recordedIn: "cmssy" } },
        d,
      ),
    ).toEqual({ skipped: "refund already recorded in cmssy" });
    expect(d.request).not.toHaveBeenCalled();
    expect(stripe.refunds.update).not.toHaveBeenCalled();
  });

  it.each([
    ["origin", "refund started in cmssy"],
    ["recordedIn", "refund already recorded in cmssy"],
  ])(
    "trusts the %s tag Stripe holds now over the untagged event",
    async (tag, skipped) => {
      const stripe = fakeStripe();
      const { retrieve, update } = stripe.refunds;
      retrieve.mockResolvedValueOnce({
        id: "re_1",
        amount: 1500,
        status: "succeeded",
        metadata: { [tag]: "cmssy" },
      });
      const d = deps(stripe, [EUR_ORDER]);

      const outcome = await recordStripeRefund(REFUND, d);

      expect(retrieve, "live refund not read").toHaveBeenCalledWith("re_1");
      expect(d.request, "refunded despite tag").toHaveBeenCalledTimes(1);
      expect(update, "tagged refund retagged").not.toHaveBeenCalled();
      expect(outcome, "live tag not reported").toEqual({ skipped });
    },
  );

  it("warns when a refund cmssy recorded fails afterwards", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = deps(fakeStripe(), []);

    await recordStripeRefund(
      { ...REFUND, status: "failed", metadata: { recordedIn: "cmssy" } },
      d,
    );

    expect(warn).toHaveBeenCalledWith(expect.stringContaining("re_1"));
    expect(d.request).not.toHaveBeenCalled();
  });

  it("warns when a refund the order already references fails before it was tagged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stripe = fakeStripe();
    stripe.refunds.retrieve.mockResolvedValueOnce({
      id: "re_1",
      amount: 1500,
      status: "failed",
      metadata: {},
    });
    const d = deps(stripe, [orderRead(1500, [PAID], [" re_1 "])]);

    const outcome = await recordStripeRefund(REFUND, d);

    expect(
      d.request,
      "Only the order read may reach cmssy. A second call means a refund the order already counts was recorded again",
    ).toHaveBeenCalledTimes(1);
    expect(
      d.request,
      "The order read does not select refundReferences, so an untagged refund cmssy recorded cannot be recognised",
    ).toHaveBeenCalledWith(
      expect.stringContaining("refundReferences"),
      { id: "o1" },
      "read the order to refund",
    );
    expect(
      warn,
      "re_1 is in the order's refundReferences and failed on Stripe with no tag. Nobody is told the order still counts money that never left",
    ).toHaveBeenCalledWith(expect.stringContaining("re_1"));
    expect(
      stripe.refunds.update,
      "A failed refund was tagged as recorded",
    ).not.toHaveBeenCalled();
    expect(
      outcome,
      "A refund the order references was not reported as already recorded",
    ).toEqual({ skipped: "refund already recorded in cmssy" });
  });

  it("does not tag a refund cmssy refused", async () => {
    const stripe = fakeStripe();
    const d = deps(stripe, [
      EUR_ORDER,
      {
        errors: [
          {
            message: "Invalid refund amount",
            extensions: { code: "BAD_USER_INPUT" },
          },
        ],
      },
    ]);

    await recordStripeRefund(REFUND, d);

    expect(stripe.refunds.update).not.toHaveBeenCalled();
  });

  it.each(["pending", "failed", "canceled", "requires_action"])(
    "waits while the refund is %s",
    async (status) => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const d = deps(fakeStripe(), []);

      expect(await recordStripeRefund({ ...REFUND, status }, d)).toEqual({
        skipped: "refund not settled",
      });
      expect(d.request).not.toHaveBeenCalled();
    },
  );

  it("skips a payment that is not a cmssy order", async () => {
    const d = deps(fakeStripe({}, { pi_1: { metadata: {} } }), []);

    expect(await recordStripeRefund(REFUND, d)).toEqual({
      skipped: "payment is not a cmssy order",
    });
    expect(d.request).not.toHaveBeenCalled();
  });

  it("hands a refund in another currency than the order's to a person", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d = deps(fakeStripe(), [EUR_ORDER]);

    expect(
      await recordStripeRefund({ ...REFUND, currency: "pln", amount: 6450 }, d),
    ).toEqual({ skipped: "paid in another currency" });
    expect(d.request).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
  });

  it("reports what cmssy refuses", async () => {
    const d = deps(fakeStripe(), [
      EUR_ORDER,
      {
        errors: [
          {
            message: "Invalid refund amount",
            extensions: { code: "BAD_USER_INPUT" },
          },
        ],
      },
    ]);

    expect(await recordStripeRefund(REFUND, d)).toEqual({
      refused: "Invalid refund amount",
    });
  });

  it("throws when cmssy fails so Stripe sends the event again", async () => {
    const d = deps(fakeStripe(), [
      EUR_ORDER,
      { errors: [{ message: "boom", extensions: { code: "CONFLICT" } }] },
    ]);

    await expect(recordStripeRefund(REFUND, d)).rejects.toThrow("boom");
  });
});

function orderRead(
  refundedAmount: number,
  payments: Array<{ provider: string | null; reference: string }>,
  refundReferences: string[] = [],
): AdminResult<unknown> {
  return {
    data: {
      order: {
        get: {
          id: "o1",
          currency: "EUR",
          refundedAmount,
          refundReferences,
          payments,
        },
      },
    },
    errors: [],
  };
}

const PAID = { provider: "stripe", reference: "pi_1" };

describe("refundOnStripe", () => {
  it("refunds on Stripe what cmssy refunded beyond Stripe's open refunds", async () => {
    const stripe = fakeStripe({
      pi_1: [
        { amount: 1000, status: "succeeded" },
        { amount: 300, status: "pending" },
        { amount: 700, status: "failed" },
      ],
    });
    const d = deps(stripe, [orderRead(2000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({ refunded: 700 });
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      {
        payment_intent: "pi_1",
        amount: 700,
        metadata: { cmssyOrderId: "o1", origin: "cmssy" },
      },
      { idempotencyKey: "cmssy-refund-o1-pi_1-1300" },
    );
  });

  it("never sends again a refund of its own that failed on Stripe", async () => {
    const stripe = fakeStripe({
      pi_1: [{ amount: 1000, status: "failed", metadata: { origin: "cmssy" } }],
    });
    const d = deps(stripe, [orderRead(1500, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({ refunded: 500 });
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 500 }),
      { idempotencyKey: "cmssy-refund-o1-pi_1-1000" },
    );
  });

  it("never sends again a Dashboard refund cmssy recorded that failed later", async () => {
    const stripe = fakeStripe({
      pi_1: [
        { amount: 1000, status: "failed", metadata: { recordedIn: "cmssy" } },
      ],
    });
    const d = deps(stripe, [orderRead(1000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({
      skipped: "Stripe already holds this refund",
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
  });

  it("counts an untagged failed refund the order references and sends only the rest", async () => {
    const stripe = fakeStripe({
      pi_1: [
        { amount: 1500, status: "failed" },
        { amount: 700, status: "failed" },
      ],
    });
    const d = deps(stripe, [orderRead(2000, [PAID], [" re_0 "])]);

    const outcome = await refundOnStripe("o1", d);

    expect(
      d.request,
      "The order read does not select refundReferences, so a recorded refund whose tag write failed looks unrecorded",
    ).toHaveBeenCalledWith(
      expect.stringContaining("refundReferences"),
      { id: "o1" },
      "read the order to refund",
    );
    expect(
      stripe.refunds.create,
      "One refund of 500 is owed. More calls or another amount means re_0 (1500, in refundReferences) was sent again or the unreferenced failed re_1 (700) was counted",
    ).toHaveBeenCalledTimes(1);
    expect(
      stripe.refunds.create,
      "The refund must be 500 keyed on the 1500 cmssy already holds. 2000 with key -0 means re_0 was ignored for lack of a tag",
    ).toHaveBeenCalledWith(
      {
        payment_intent: "pi_1",
        amount: 500,
        metadata: { cmssyOrderId: "o1", origin: "cmssy" },
      },
      { idempotencyKey: "cmssy-refund-o1-pi_1-1500" },
    );
    expect(outcome, "Reported amount differs from the 500 sent").toEqual({
      refunded: 500,
    });
  });

  it("counts the refunds on every page Stripe lists", async () => {
    const stripe = fakeStripe(
      {
        pi_1: [
          { amount: 100, status: "succeeded" },
          { amount: 200, status: "succeeded" },
          { amount: 300, status: "succeeded" },
        ],
      },
      {},
      2,
    );
    const d = deps(stripe, [orderRead(1000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({ refunded: 400 });
    expect(stripe.refunds.list).toHaveBeenCalledTimes(2);
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 400 }),
      { idempotencyKey: "cmssy-refund-o1-pi_1-600" },
    );
  });

  it("does nothing when Stripe already holds the refund", async () => {
    const stripe = fakeStripe({
      pi_1: [{ amount: 2000, status: "succeeded" }],
    });
    const d = deps(stripe, [orderRead(2000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({
      skipped: "Stripe already holds this refund",
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
  });

  it("spreads the refund over the order's payments", async () => {
    const stripe = fakeStripe(
      { pi_1: [{ amount: 4000, status: "succeeded" }] },
      { pi_1: { amount_received: 4000 }, pi_2: { amount_received: 3000 } },
    );
    const d = deps(stripe, [
      orderRead(6000, [PAID, { provider: "stripe", reference: "pi_2" }]),
    ]);

    expect(await refundOnStripe("o1", d)).toEqual({ refunded: 2000 });
    expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ payment_intent: "pi_2", amount: 2000 }),
      { idempotencyKey: "cmssy-refund-o1-pi_2-0" },
    );
  });

  it("hands a payment in another currency than the order's to a person", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stripe = fakeStripe({}, { pi_1: { currency: "pln" } });
    const d = deps(stripe, [orderRead(1000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({
      skipped: "paid in another currency",
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
  });

  it.each([
    ["a payment recorded by hand", { provider: null, reference: "wire-1" }],
    ["a Checkout session reference", { ...PAID, reference: "cs_1" }],
  ])("leaves an order with %s alone", async (_, payment) => {
    const stripe = fakeStripe();
    const d = deps(stripe, [orderRead(1000, [PAID, payment])]);

    expect(await refundOnStripe("o1", d)).toEqual({
      skipped: "order was not paid through Stripe alone",
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
  });

  it("reports what Stripe refuses", async () => {
    const stripe = fakeStripe();
    stripe.refunds.create.mockRejectedValue(
      new Stripe.errors.StripeInvalidRequestError({
        message: "Charge has already been refunded.",
      }),
    );
    const d = deps(stripe, [orderRead(1000, [PAID])]);

    expect(await refundOnStripe("o1", d)).toEqual({
      refused: "Charge has already been refunded.",
    });
  });

  it.each([
    [
      "Stripe cannot be reached",
      new Stripe.errors.StripeConnectionError({ message: "socket hang up" }),
    ],
    [
      "two refunds race for one key",
      new Stripe.errors.StripeIdempotencyError({ message: "Keys reused" }),
    ],
  ])("throws when %s so cmssy sends the event again", async (_, error) => {
    const stripe = fakeStripe();
    stripe.refunds.create.mockRejectedValue(error);
    const d = deps(stripe, [orderRead(1000, [PAID])]);

    await expect(refundOnStripe("o1", d)).rejects.toThrow(error.message);
  });
});

describe("a currency Stripe counts in hundredths and cmssy does not", () => {
  it("records the refund in whole krona", () => {
    expect(
      refundFromStripe({
        id: "re_1",
        amount: 50000,
        currency: "isk",
        status: "succeeded",
        payment_intent: "pi_1",
        metadata: {},
      } as Stripe.Refund).amount,
    ).toBe(500);
  });

  it("refunds on Stripe in hundredths and reports whole krona", async () => {
    const stripe = fakeStripe(
      { pi_1: [{ amount: 20000, status: "succeeded" }] },
      { pi_1: { currency: "isk", amount_received: 100000 } },
    );
    const read = orderRead(500, [PAID]);
    const { get } = (read.data as { order: { get: { currency: string } } })
      .order;
    get.currency = "ISK";

    expect(await refundOnStripe("o1", deps(stripe, [read]))).toEqual({
      refunded: 300,
    });
    expect(stripe.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 30000 }),
      expect.anything(),
    );
  });
});
