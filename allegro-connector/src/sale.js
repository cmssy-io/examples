export function required(value, message) {
  if (!value) throw new Error(message);
  return value;
}

export function minor(price) {
  required(
    price?.currency === "PLN" && /^\d{1,9}(\.\d{1,2})?$/.test(price.amount),
    "Expected PLN and exact grosze",
  );
  const [whole, fraction = ""] = String(price.amount).split(".");
  const amount = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  required(amount <= 2147483647, "Amount too large");
  return amount;
}

function vat(value, rate) {
  required(
    /^\d{1,3}(\.\d{1,2})?$/.test(rate) && Number(rate) <= 100,
    "Missing or invalid VAT",
  );
  const bp = BigInt(Math.round(Number(rate) * 100));
  const denominator = 10000n + bp;
  return {
    taxRate: Number(rate),
    tax: Number((BigInt(value) * bp + denominator / 2n) / denominator),
  };
}

export function sale(form, account, settings = {}) {
  required(
    form.status === "READY_FOR_PROCESSING" && form.lineItems?.length,
    "Order is not ready",
  );
  const totals = {
    subtotal: 0,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: minor(form.summary.totalToPay),
  };
  const lines = form.lineItems.map((item) => {
    const { id, quantity, offer } = item;
    required(
      Number.isSafeInteger(quantity) && quantity > 0 && quantity < 2147483648,
      "Invalid quantity",
    );
    required(
      !item.selectedAdditionalServices?.length &&
        !item.deposit &&
        !item.reconciliation?.value,
      "Unsupported service or adjustment",
    );
    const unitPrice = minor(item.originalPrice ?? item.price);
    const total = minor(item.price) * quantity;
    const discount = unitPrice * quantity - total;
    required(
      discount >= 0 && Number.isSafeInteger(total + discount),
      "Invalid line amount",
    );
    const taxes = vat(total, item.tax?.rate ?? settings.FALLBACK_VAT);
    totals.subtotal += unitPrice * quantity;
    totals.discount += discount;
    totals.tax += taxes.tax;
    return {
      id,
      name: offer.name,
      sku: offer.external?.id || null,
      quantity,
      unitPrice,
      total,
      discount,
      ...taxes,
    };
  });
  let shipping;
  if (form.delivery?.cost) {
    const price = minor(form.delivery.cost);
    shipping = {
      label: form.delivery.method?.name || "Allegro",
      price,
      ...vat(price, price ? settings.SHIPPING_VAT : 0),
    };
    totals.shipping = price;
    totals.tax += shipping.tax;
  }
  required(
    totals.subtotal - totals.discount + totals.shipping === totals.total,
    "Order total mismatch",
  );
  const soldAt = new Date(
    Math.min(...form.lineItems.map((item) => Date.parse(item.boughtAt))),
  ).toISOString();
  return {
    source: { marketplace: "allegro", account },
    saleId: form.id,
    currency: "PLN",
    pricesIncludeTax: true,
    taxRounding: "PER_LINE",
    soldAt,
    lines,
    shipping,
    totals,
  };
}

const PRECISIONS = [
  ["MILLISECOND", /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/],
  ["SECOND", /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/],
];

function soldAtPrecision(form, soldAt) {
  for (const { boughtAt } of form.lineItems) {
    required(
      typeof boughtAt === "string" && Number.isFinite(Date.parse(boughtAt)),
      "Invalid purchase date",
    );
    if (PRECISIONS.some(([, pattern]) => pattern.test(boughtAt)))
      required(
        new Date(boughtAt).toISOString() ===
          boughtAt.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z"),
        "Invalid purchase date",
      );
  }
  const earliest = form.lineItems
    .map((item) => item.boughtAt)
    .filter((at) => new Date(at).toISOString() === soldAt)
    .map((at) => PRECISIONS.findIndex(([, format]) => format.test(at)));
  const coarsest = earliest.includes(-1) ? -1 : Math.max(...earliest);
  return PRECISIONS[coarsest]?.[0] ?? "UNKNOWN";
}

export function channelSale(form, account, settings, links, namespace) {
  required(
    typeof namespace === "string" && namespace.trim(),
    "Missing offer namespace",
  );
  const byOffer = new Map(links.map((link) => [link.offerId, link]));
  required(byOffer.size === links.length, "Ambiguous offer link");
  const doc = sale(form, account, settings);
  doc.lines.forEach((line, index) => {
    const { id, external } = form.lineItems[index].offer;
    const link = required(byOffer.get(id), "Unmapped offer");
    required(
      typeof link.sku === "string" &&
        link.sku &&
        link.externalId !== link.sku &&
        external?.id === (link.externalId ?? link.sku),
      "Offer does not match its link",
    );
    line.sku = link.sku;
    line.offer = { namespace, externalOfferId: id };
  });
  return { ...doc, soldAtPrecision: soldAtPrecision(form, doc.soldAt) };
}
