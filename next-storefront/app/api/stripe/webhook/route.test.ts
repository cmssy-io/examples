import { beforeEach, expect, it, vi } from "vitest";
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

async function paid(session: object) {
  constructEventAsync.mockResolvedValue({
    type: "checkout.session.completed",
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
  const response = await POST(
    new Request("https://shop.example.com/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "test" },
      body: "{}",
    }),
  );
  return response.json();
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
