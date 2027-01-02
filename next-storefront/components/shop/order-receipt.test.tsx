import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import OrderPage from "@/app/(shop)/order/[id]/page";
import { copyFor } from "@/lib/shop-copy";
import { paymentAction } from "@/lib/stripe";
import { paymentLabel, showsPayment } from "./order-receipt";

vi.mock("@/lib/cmssy/session", () => ({
  currentUser: async () => ({ id: "buyer" }),
}));
vi.mock("./account-order", () => ({
  AccountOrder: ({ action }: { action: string }) => <span>{action}</span>,
}));
const guest = vi.hoisted(() => vi.fn());
vi.mock("@/services/orders", () => ({
  fetchOrderByToken: guest,
  getMyOrder: async () => ({
    state: "open",
    paymentStatus: "unpaid",
    balanceDue: 1100,
  }),
}));
vi.mock("@/services/site", () => ({
  fetchShopSettings: async () => ({ orderFields: [] }),
}));
vi.mock("@/lib/locale", async () => ({
  ...(await import("@/lib/locale-path")),
  shopLocale: async () => ({ locale: "pl", defaultLocale: "en" }),
}));
vi.mock("@/lib/stripe", async (original) => ({
  ...(await original<typeof import("@/lib/stripe")>()),
  payOnline: () => true,
}));
vi.mock("./order-returns", () => ({ OrderReturns: () => null }));
vi.mock("./order-fields", () => ({ OrderCustomFields: () => null }));
vi.mock("./pay-order-button", () => ({
  PayOrderButton: () => <button>Pay</button>,
}));

it("checks payment for a returning member instead of offering a second payment", async () => {
  const page = await OrderPage({
    params: Promise.resolve({ id: "one" }),
    searchParams: Promise.resolve({ paid: "1" }),
  });
  expect(renderToStaticMarkup(page)).toContain(">check<");
});

async function confirmation(state: "open" | "canceled") {
  guest.mockResolvedValueOnce({
    id: "one",
    orderNumber: 1,
    state,
    paymentStatus: "unpaid",
    balanceDue: 1100,
    customerEmail: "guest@example.test",
    currency: "PLN",
    total: 1100,
    subtotal: 1100,
  });
  return renderToStaticMarkup(
    await OrderPage({
      params: Promise.resolve({ id: "one" }),
      searchParams: Promise.resolve({ token: "a+b", paid: "1" }),
    }),
  );
}

it("keeps the guest link when checking payment without promising a payment or email", async () => {
  const page = await confirmation("open");
  expect(page).toContain('href="/pl/order/one?token=a%2Bb"');
  expect(page).toContain("Płatność nie została jeszcze potwierdzona");
  expect(page).toContain("guest@example.test");
  expect(page).not.toMatch(/wysłano|płatność otrzymana|<button/i);
});

it("does not ask for payment after cancellation", async () => {
  const page = await confirmation("canceled");
  expect(page).toContain("To zamówienie zostało anulowane");
  expect(page).toContain("Nieopłacone");
  expect(page).not.toMatch(/oczekuje na płatność|sprawdź status|<button/i);
});

describe("order payment", () => {
  it.each([
    ["en", "Awaiting payment", "Partially refunded"],
    ["pl", "Oczekuje na płatność", "Częściowy zwrot"],
    ["no", "Avventer betaling", "Delvis refundert"],
  ])(
    "labels the recorded status without assuming credit terms in %s",
    (locale, unpaid, partial) => {
      const copy = copyFor(locale);
      expect(
        paymentLabel({ state: "open", paymentStatus: "unpaid" }, copy),
      ).toBe(unpaid);
      expect(
        paymentLabel(
          { state: "open", paymentStatus: "partially_refunded" },
          copy,
        ),
      ).toBe(partial);
    },
  );

  it("keeps a partial refund visible when the order progress is paid", () => {
    const order = {
      state: "open",
      fulfillmentStatus: "unfulfilled",
      deliveryStatus: "none",
    };
    expect(showsPayment({ ...order, paymentStatus: "paid" })).toBe(false);
    expect(
      showsPayment({ ...order, paymentStatus: "partially_refunded" }),
    ).toBe(true);
  });

  it("only offers a status check after the online checkout redirect", () => {
    const order = {
      state: "open",
      balanceDue: 1100,
      paymentStatus: "unpaid",
    } as const;
    expect(paymentAction(order, false, "1")).toBeNull();
    expect(paymentAction(order, true, "0")).toBe("pay");
    expect(paymentAction(order, true)).toBe("pay");
    expect(paymentAction(order, true, "1")).toBe("check");
    for (const flag of [undefined, "1"]) {
      for (const paymentStatus of ["refunded", "partially_refunded", "paid"]) {
        expect(
          paymentAction({ ...order, paymentStatus }, true, flag),
        ).toBeNull();
      }
      expect(paymentAction({ ...order, balanceDue: 0 }, true, flag)).toBeNull();
      expect(
        paymentAction({ ...order, state: "canceled" }, true, flag),
      ).toBeNull();
    }
  });
});
