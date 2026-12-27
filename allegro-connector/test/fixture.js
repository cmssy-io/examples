export const price = (amount) => ({ currency: "PLN", amount });
export function sample() {
  return {
    id: "e788f26e-a230-4156-b81d-7f6f09970493",
    status: "READY_FOR_PROCESSING",
    lineItems: [
      {
        id: "75cf037e-ec2e-40f3-8976-cf77aa48c544",
        offer: { id: "4001", name: "QA Mug", external: { id: "QA-MUG" } },
        quantity: 2,
        price: price("12.30"),
        originalPrice: price("15.00"),
        tax: { rate: "23.00" },
        boughtAt: "2026-12-26T12:00:00Z",
      },
    ],
    delivery: { method: { name: "Sandbox" }, cost: price("1.23") },
    summary: { totalToPay: price("25.83") },
  };
}
export const config = { ALLEGRO_SELLER_ID: "123456789", SHIPPING_VAT: "23" };
export function mock(f, events = []) {
  const offer = {
    id: "4001",
    external: { id: "QA-MUG" },
    stock: { available: 60 },
  };
  const seller = { id: config.ALLEGRO_SELLER_ID };
  const refunds = [
    {
      id: "r1",
      order: { id: f.id },
      status: "SUCCESS",
      totalValue: price("12.30"),
    },
  ];
  const api = async (path, body) => {
    if (path.startsWith("/sale/offer-quantity-change-commands/") && body) {
      offer.stock.available += body.modification.value;
      return {
        id: path.split("/").pop(),
        completedAt: new Date().toISOString(),
        taskCount: { total: 1, success: 1, failed: 0 },
      };
    }
    if (path === "/me") return seller;
    if (path === "/order/checkout-forms/" + f.id) return f;
    if (path === "/sale/product-offers/4001") {
      if (body) offer.stock = body.stock;
      return offer;
    }
    if (path.startsWith("/order/events?")) return { events };
    if (
      path.startsWith("/payments/refunds?limit=") ||
      path.startsWith("/payments/refunds?order.id=" + f.id + "&")
    )
      return { refunds };
    throw Error("Unexpected request " + path);
  };
  return { api, offer, refunds };
}
