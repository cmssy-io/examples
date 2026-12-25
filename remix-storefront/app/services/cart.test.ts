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
    checkout: { id: "checkout" },
  },
};

function wire() {
  const sent: { query: string; variables: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("siteConfig")) {
      return Response.json({
        data: {
          public: { siteConfig: { workspaceId: "w1", defaultLanguage: "en" } },
        },
      });
    }
    sent.push({ query, variables });
    return Response.json({ data: answered });
  });
  return sent;
}

function operation(query: string): string {
  return query.trim().split("(")[0];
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
const order = {
  customerEmail: "buyer@example.com",
  poNumber: "PO-1",
  customerNote: "ring twice",
  customFields: { gift: true },
  shippingAddress: null,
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

    expect(sent[0].variables).toEqual({ ...input, workspaceId: "w1" });
    expect(forwarded(sent[0].query)).toEqual(
      [...Object.keys(input), "workspaceId"].sort(),
    );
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
      { workspaceId: "w1" },
      { id: "get" },
    ],
    [
      "addToCart",
      () => cart.addToCart(auth, line),
      "mutation AddToCart",
      {
        workspaceId: "w1",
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
      { workspaceId: "w1", itemId: "i1", quantity: 3 },
      { id: "updateItem" },
    ],
    [
      "removeItem",
      () => cart.removeItem(auth, "i1"),
      "mutation RemoveCartItem",
      { workspaceId: "w1", itemId: "i1" },
      { id: "removeItem" },
    ],
    [
      "clearCart",
      () => cart.clearCart(auth),
      "mutation ClearCart",
      { workspaceId: "w1" },
      { id: "clear" },
    ],
    [
      "applyDiscount",
      () => cart.applyDiscount(auth, "SPRING10"),
      "mutation ApplyDiscount",
      { workspaceId: "w1", code: "SPRING10" },
      { id: "applyDiscount" },
    ],
    [
      "removeDiscount",
      () => cart.removeDiscount(auth),
      "mutation RemoveDiscount",
      { workspaceId: "w1" },
      { id: "removeDiscount" },
    ],
    [
      "setShippingMethod",
      () => cart.setShippingMethod(auth, "courier"),
      "mutation SetShippingMethod",
      { workspaceId: "w1", shippingMethodId: "courier" },
      { id: "setShippingMethod" },
    ],
    [
      "checkout",
      () => cart.checkout(auth, order),
      "mutation Checkout",
      {
        workspaceId: "w1",
        customerEmail: "buyer@example.com",
        poNumber: "PO-1",
        customerNote: "ring twice",
        customFields: { gift: true },
        shippingAddress: null,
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
