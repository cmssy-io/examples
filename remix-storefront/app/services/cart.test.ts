import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

const auth = { cartToken: "cart-1", visitorAddress: null };

const cart = await import("./cart");

const answered = {
  cart: {
    get: { id: "get" },
    addItem: { id: "addItem" },
    updateItem: { id: "updateItem" },
    removeItem: { id: "removeItem" },
    clear: { id: "clear" },
    applyDiscount: { id: "applyDiscount" },
    removeDiscount: { id: "removeDiscount" },
    setShippingMethod: { id: "setShippingMethod" },
    setShippingAddress: { id: "setShippingAddress" },
    checkout: { id: "checkout" },
  },
};

function wire() {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    expect(query).not.toContain("PublicSiteConfig");
    expect(variables).not.toHaveProperty("workspaceId");
    sent.push({ query, variables });
    return Response.json({ data: answered });
  });
  return sent;
}

function operation(query: string): string {
  return query.trim().split(/[({]/)[0].trim();
}

function forwarded(query: string): string[] {
  const fields = [...query.matchAll(/(\w+):\s*\$(\w+)/g)]
    .filter(([, field, variable]) => field === variable)
    .map(([, field]) => field);
  return [...new Set(fields)].sort();
}

const line = {
  recordId: "p1",
  quantity: 2,
  variantSelections: { size: "m" },
};
const change = { itemId: "i1", quantity: 3 };
const address = {
  name: "Jan Test",
  company: null,
  line1: "Prosta 1",
  line2: null,
  postalCode: "00-001",
  city: "Warszawa",
  region: null,
  country: "PL",
  phone: null,
  vatId: null,
};
const order = {
  customerEmail: "buyer@example.com",
  poNumber: "PO-1",
  customerNote: "ring twice",
  customFields: { gift: true },
  shippingAddress: null,
  expectedTotal: 2485,
};

describe("cart documents", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ["addToCart", () => cart.addToCart(auth, line), line],
    ["updateItem", () => cart.updateItem(auth, change), change],
    ["checkout", () => cart.checkout(auth, order), order],
  ])("%s sends every field of its input to the API", async (_name, send, input) => {
    const sent = wire();

    await send();

    expect(sent[0].variables).toEqual(input);
    expect(forwarded(sent[0].query)).toEqual(Object.keys(input).sort());
  });
});

describe("cart requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    [
      "getCart",
      () => cart.getCart(auth),
      "query Cart",
      {},
      { id: "get" },
    ],
    [
      "addToCart",
      () => cart.addToCart(auth, line),
      "mutation AddToCart",
      {
        recordId: "p1",
        quantity: 2,
        variantSelections: { size: "m" },
      },
      { id: "addItem" },
    ],
    [
      "updateItem",
      () => cart.updateItem(auth, change),
      "mutation UpdateCartItem",
      { itemId: "i1", quantity: 3 },
      { id: "updateItem" },
    ],
    [
      "removeItem",
      () => cart.removeItem(auth, "i1"),
      "mutation RemoveCartItem",
      { itemId: "i1" },
      { id: "removeItem" },
    ],
    [
      "clearCart",
      () => cart.clearCart(auth),
      "mutation ClearCart",
      {},
      { id: "clear" },
    ],
    [
      "applyDiscount",
      () => cart.applyDiscount(auth, "SPRING10"),
      "mutation ApplyDiscount",
      { code: "SPRING10" },
      { id: "applyDiscount" },
    ],
    [
      "removeDiscount",
      () => cart.removeDiscount(auth),
      "mutation RemoveDiscount",
      {},
      { id: "removeDiscount" },
    ],
    [
      "setShippingMethod",
      () => cart.setShippingMethod(auth, "courier"),
      "mutation SetShippingMethod",
      { shippingMethodId: "courier" },
      { id: "setShippingMethod" },
    ],
    [
      "setShippingAddress",
      () => cart.setShippingAddress(auth, address),
      "mutation SetShippingAddress",
      { shippingAddress: address },
      { id: "setShippingAddress" },
    ],
    [
      "checkout",
      () => cart.checkout(auth, order),
      "mutation Checkout",
      {
        customerEmail: "buyer@example.com",
        poNumber: "PO-1",
        customerNote: "ring twice",
        customFields: { gift: true },
        shippingAddress: null,
        expectedTotal: 2485,
      },
      { id: "checkout" },
    ],
  ])(
    "%s sends its document and its input, and returns the answer",
    async (_name, send, document, variables, answer) => {
      const sent = wire();

      expect(await send()).toEqual(answer);
      expect(sent).toHaveLength(1);
      expect(operation(sent[0].query)).toBe(document);
      expect(sent[0].variables).toEqual(variables);
      expect(forwarded(sent[0].query)).toEqual(Object.keys(variables).sort());
    },
  );
});

describe("checkoutOrReview", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function refuse(extensions: Record<string, unknown>, next: () => Response) {
    const sent: string[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      const { query } = JSON.parse(String(init.body));
      sent.push(operation(query));
      return sent.length === 1
        ? Response.json({ errors: [{ message: "refused", extensions }] })
        : next();
    });
    return sent;
  }
  const answer = () => Response.json({ data: answered });

  it("answers with the order when the total is still the one shown", async () => {
    const sent = wire();
    expect(await cart.checkoutOrReview(auth, order)).toEqual({
      order: { id: "checkout" },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].variables.expectedTotal).toBe(2485);
  });

  it.each([
    ["CART_REPRICED", "BAD_USER_INPUT"],
    ["BUYER_CHANGED", "CONFLICT"],
  ])("reads the cart again on %s", async (reason, code) => {
    const sent = refuse({ code, reason }, answer);
    expect(
      await cart.checkoutOrReview(auth, { ...order, shippingAddress: address }),
    ).toEqual({ review: { id: "get" } });
    expect(sent).toEqual(["mutation Checkout", "query Cart"]);
  });

  it("gives the cart the address again when the tax changed with it", async () => {
    const sent = refuse(
      { code: "CONFLICT", reason: "TAX_TREATMENT_CHANGED" },
      answer,
    );
    expect(
      await cart.checkoutOrReview(auth, { ...order, shippingAddress: address }),
    ).toEqual({ review: { id: "setShippingAddress" } });
    expect(sent).toEqual(["mutation Checkout", "mutation SetShippingAddress"]);
  });

  it("still asks for a review when the cart cannot be read again", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    refuse({ code: "BAD_USER_INPUT", reason: "CART_REPRICED" }, () =>
      Response.json({
        errors: [{ message: "no", extensions: { code: "FORBIDDEN" } }],
      }),
    );
    expect(await cart.checkoutOrReview(auth, order)).toEqual({ review: null });
    expect(log).toHaveBeenCalledOnce();
  });

  it.each([
    [{ code: "CONFLICT", reason: "PRODUCT_NOT_SOLD" }],
    [{ code: "BAD_USER_INPUT" }],
  ])("passes any other refusal on (%j)", async (extensions) => {
    const sent = refuse(extensions, answer);
    await expect(cart.checkoutOrReview(auth, order)).rejects.toThrow("refused");
    expect(sent).toEqual(["mutation Checkout"]);
  });
});
