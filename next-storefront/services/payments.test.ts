import { beforeEach, expect, it, vi } from "vitest";
import { createPaymentSession } from "./payments";

const sessions = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  expire: vi.fn(),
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
  sessions.create.mockResolvedValue({ url: "https://pay.example.com/new" });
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

it("reuses the open session that asks for the same money", async () => {
  sessions.list.mockResolvedValue({
    data: [
      {
        id: "cs_1",
        amount_total: 210000,
        url: "https://pay.example.com/open",
        metadata: { cmssyOrderId: "o1" },
      },
    ],
  });
  expect(await pay("ISK", 2100)).toBe("https://pay.example.com/open");
  expect(sessions.create).not.toHaveBeenCalled();
});
