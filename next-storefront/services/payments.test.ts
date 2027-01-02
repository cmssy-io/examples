import Stripe from "stripe";
import { beforeEach, expect, it, vi } from "vitest";
import { createPaymentSession } from "./payments";

const sessions = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  expire: vi.fn(),
  retrieve: vi.fn(),
  stillPayable: vi.fn(),
}));

vi.mock("@/cmssy.config", () => ({ cmssy: {} }));
vi.mock("@/lib/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/stripe")>()),
  payOnline: () => true,
  stripeClient: () => ({ checkout: { sessions } }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  sessions.list.mockResolvedValue({ data: [] });
  sessions.stillPayable.mockResolvedValue(true);
  sessions.retrieve.mockResolvedValue({
    status: "open",
    id: "cs_new",
    url: "https://pay.example.com/new",
  });
  sessions.create.mockResolvedValue({
    id: "cs_new",
    url: "https://pay.example.com/new",
  });
});

function pay(currency: string, amount: number) {
  return createPaymentSession({
    orderId: "o1",
    orderNumber: 42,
    currency,
    amount,
    customerEmail: "buyer@example.com",
    confirmationUrl: "https://shop.example.com/order/o1",
    locale: "en",
    stillPayable: sessions.stillPayable,
  });
}

it.each([
  ["EUR", 2100, 2100],
  ["JPY", 2100, 2100],
  ["ISK", 2100, 210000],
  ["UGX", 2100, 210000],
])("charges %s %i as %i on Stripe", async (currency, amount, charged) => {
  expect(await pay(currency, amount)).toBe("https://pay.example.com/new");
  const [session, options] = sessions.create.mock.calls[0]!;
  expect(session.line_items[0].price_data).toMatchObject({
    currency: currency.toLowerCase(),
    unit_amount: charged,
  });
  expect(options.idempotencyKey).toBe(`cmssy-order-o1-${charged}`);
});

it.each(["new", "reused"])(
  "expires a %s session when a refund lands before handoff",
  async (kind) => {
    const reused = kind === "reused";
    if (reused)
      sessions.list.mockResolvedValueOnce({
        data: [
          {
            id: "cs_open",
            metadata: { cmssyOrderId: "o1" },
            currency: "pln",
            amount_total: 6000,
            url: "https://pay.example.com/open",
          },
        ],
      });
    sessions.stillPayable.mockResolvedValueOnce(false);
    expect(await pay("PLN", 6000)).toBeNull();
    expect(reused ? sessions.list : sessions.create).toHaveBeenCalledBefore(
      sessions.stillPayable,
    );
    expect(sessions.expire).toHaveBeenCalledWith(reused ? "cs_open" : "cs_new");
    expect(sessions.create).toHaveBeenCalledTimes(reused ? 0 : 1);
  },
);

it("withholds the link without expiring a session on lost access", async () => {
  sessions.stillPayable.mockResolvedValueOnce(null);
  expect(await pay("PLN", 6000)).toBeNull();
  expect(sessions.expire).not.toHaveBeenCalled();
});
const stale = {
  id: "cs_stale",
  amount_total: 6000,
  currency: "pln",
  url: "https://pay.example.com/stale",
  metadata: { cmssyOrderId: "o1" },
};
it("uses the same replacement when another retry already expired the old amount", async () => {
  sessions.list.mockImplementation(async () => ({ data: [stale] }));
  sessions.expire
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(new Stripe.errors.StripeInvalidRequestError());
  sessions.retrieve.mockImplementation(async (id) =>
    id === "cs_stale"
      ? { id, status: "expired" }
      : { id, status: "open", url: "https://pay.example.com/replacement" },
  );
  const urls = await Promise.all([pay("PLN", 4000), pay("PLN", 4000)]);
  expect(urls).toEqual([
    "https://pay.example.com/replacement",
    "https://pay.example.com/replacement",
  ]);
  expect(sessions.retrieve).toHaveBeenCalledWith("cs_stale");
  expect(
    sessions.create.mock.calls.map(([, options]) => options.idempotencyKey),
  ).toEqual(["cmssy-order-o1-4000-cs_stale", "cmssy-order-o1-4000-cs_stale"]);
});
it("never replaces a completed checkout after Stripe refuses expiry", async () => {
  sessions.list.mockResolvedValue({ data: [stale] });
  sessions.expire.mockRejectedValueOnce(
    new Stripe.errors.StripeInvalidRequestError(),
  );
  sessions.retrieve.mockResolvedValueOnce({ ...stale, status: "complete" });
  expect(await pay("PLN", 4000)).toBeNull();
  expect(sessions.create).not.toHaveBeenCalled();
});
it("does not switch keys if the original Stripe key expires between two retries", async () => {
  const base = "cmssy-order-o1-6000";
  const expired = [
    { id: "cs_B", metadata: { cmssyOrderId: "o1" } },
    { id: "cs_A", metadata: { cmssyOrderId: "o1" } },
  ];
  sessions.list.mockImplementation(async ({ status }) => ({
    data: status === "expired" ? expired : [],
  }));
  let cached = true;
  sessions.create.mockImplementation(async (_params, { idempotencyKey }) => {
    if (idempotencyKey !== base) return { id: "cs_C" };
    if (!cached) return { id: "cs_D" };
    cached = false;
    return { id: "cs_A" };
  });
  sessions.retrieve.mockImplementation(async (id) => ({
    id,
    status: id === "cs_A" ? "expired" : "open",
    url: "https://pay.example.com/" + id,
  }));
  const urls = await Promise.all([pay("PLN", 6000), pay("PLN", 6000)]);
  expect(urls).toEqual([
    "https://pay.example.com/cs_C",
    "https://pay.example.com/cs_C",
  ]);
  expect(
    sessions.create.mock.calls.map(([, options]) => options.idempotencyKey),
  ).toEqual([base + "-cs_B", base + "-cs_B"]);
});
it("withholds a stale replay and waits for a new attempt", async () => {
  sessions.create.mockResolvedValueOnce({
    id: "cs_old",
    url: "https://pay.example.com/expired",
  });
  sessions.retrieve.mockResolvedValueOnce({
    id: "cs_old",
    status: "expired",
    url: null,
  });
  expect(await pay("PLN", 6000)).toBeNull();
  expect(sessions.create).toHaveBeenCalledOnce();
});
it("uses the last expiry for this order after two sessions expire", async () => {
  sessions.list
    .mockResolvedValueOnce({ data: [] })
    .mockResolvedValueOnce({
      data: [{ id: "cs_other", metadata: { cmssyOrderId: "o2" } }],
      has_more: true,
    })
    .mockResolvedValueOnce({
      data: [
        { id: "cs_B", metadata: { cmssyOrderId: "o1" } },
        { id: "cs_A", metadata: { cmssyOrderId: "o1" } },
      ],
    });
  sessions.create.mockImplementationOnce(async (_params, options) => ({
    id: options.idempotencyKey.endsWith("-cs_B") ? "cs_C" : "cs_B",
  }));
  sessions.retrieve.mockImplementationOnce(async (id) =>
    id === "cs_C"
      ? { id, status: "open", url: "https://pay.example.com/current" }
      : { id, status: "expired", url: null },
  );
  expect(await pay("PLN", 6000)).toBe("https://pay.example.com/current");
  expect(sessions.list).toHaveBeenLastCalledWith(
    expect.objectContaining({
      status: "expired",
      starting_after: "cs_other",
      customer_details: { email: "buyer@example.com" },
    }),
  );
  expect(sessions.create).toHaveBeenCalledOnce();
});

it("does not replace a completed session during a webhook delay", async () => {
  sessions.retrieve.mockResolvedValueOnce({
    id: "cs_new",
    status: "complete",
    url: null,
  });
  expect(await pay("PLN", 6000)).toBeNull();
  expect(sessions.create).toHaveBeenCalledOnce();
});
it("reuses the open session that asks for the same money", async () => {
  sessions.list.mockResolvedValue({
    data: [
      {
        id: "cs_1",
        amount_total: 210000,
        currency: "isk",
        url: "https://pay.example.com/open",
        metadata: { cmssyOrderId: "o1" },
      },
    ],
  });
  expect(await pay("ISK", 2100)).toBe("https://pay.example.com/open");
  expect(sessions.create).not.toHaveBeenCalled();
});
