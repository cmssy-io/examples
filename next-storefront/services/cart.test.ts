import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));
vi.mock("@/lib/cmssy/cart-cookie", () => ({
  ensureCartToken: async () => "cart-1",
  readCartToken: async () => "cart-1",
}));
vi.mock("@/lib/cmssy/member-token", () => ({
  memberAccessToken: async () => null,
}));
vi.mock("@/lib/cmssy/visitor-headers", () => ({
  visitorHeaders: async () => ({}),
}));
vi.mock("@/services/channel", () => ({ activeChannelKey: vi.fn() }));

const { activeChannelKey } = await import("@/services/channel");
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
    merge: { id: "merge" },
    checkout: { id: "checkout" },
  },
  public: { model: { records: { items: [{ id: "match" }] } } },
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
  expectedTotal: 2485,
};
const address = {
  name: "Ada Lovelace",
  line1: "12 Analytical Row",
  city: "London",
  postalCode: "N1 9GU",
  country: "GB",
};

describe("cart documents", () => {
  beforeEach(() => {
    vi.mocked(activeChannelKey).mockResolvedValue(null);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ["addToCart", () => cart.addToCart(line), line],
    ["updateItem", () => cart.updateItem(change), change],
    ["checkout", () => cart.checkout(order), order],
  ])("%s sends every field of its input to the API", async (_name, send, input) => {
    const sent = wire();

    await send();

    expect(sent[0].variables).toEqual({ ...input, workspaceId: "w1" });
    expect(forwarded(sent[0].query)).toEqual(
      [...Object.keys(input), "workspaceId", "channel"].sort(),
    );
  });
});

describe("cart requests on a channel", () => {
  beforeEach(() => {
    vi.mocked(activeChannelKey).mockResolvedValue("b2b");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    [
      "getCart",
      () => cart.getCart(),
      "query Cart",
      { workspaceId: "w1", channel: "b2b" },
      { id: "get" },
    ],
    [
      "addToCart",
      () => cart.addToCart(line),
      "mutation AddToCart",
      {
        workspaceId: "w1",
        channel: "b2b",
        recordId: "p1",
        quantity: 2,
        variantSelections: { size: "m" },
      },
      { id: "addItem" },
    ],
    [
      "updateItem",
      () => cart.updateItem(change),
      "mutation UpdateCartItem",
      { workspaceId: "w1", channel: "b2b", itemId: "i1", quantity: 3 },
      { id: "updateItem" },
    ],
    [
      "removeItem",
      () => cart.removeItem("i1"),
      "mutation RemoveCartItem",
      { workspaceId: "w1", channel: "b2b", itemId: "i1" },
      { id: "removeItem" },
    ],
    [
      "clearCart",
      () => cart.clearCart(),
      "mutation ClearCart",
      { workspaceId: "w1", channel: "b2b" },
      { id: "clear" },
    ],
    [
      "applyDiscount",
      () => cart.applyDiscount("SPRING10"),
      "mutation ApplyDiscount",
      { workspaceId: "w1", channel: "b2b", code: "SPRING10" },
      { id: "applyDiscount" },
    ],
    [
      "removeDiscount",
      () => cart.removeDiscount(),
      "mutation RemoveDiscount",
      { workspaceId: "w1", channel: "b2b" },
      { id: "removeDiscount" },
    ],
    [
      "setShippingMethod",
      () => cart.setShippingMethod("courier"),
      "mutation SetShippingMethod",
      { workspaceId: "w1", channel: "b2b", shippingMethodId: "courier" },
      { id: "setShippingMethod" },
    ],
    [
      "setShippingAddress",
      () => cart.setShippingAddress(address),
      "mutation SetShippingAddress",
      {
        workspaceId: "w1",
        channel: "b2b",
        shippingAddress: {
          name: "Ada Lovelace",
          line1: "12 Analytical Row",
          city: "London",
          postalCode: "N1 9GU",
          country: "GB",
        },
      },
      { id: "setShippingAddress" },
    ],
    [
      "mergeCart",
      () => cart.mergeCart(),
      "mutation MergeCart",
      { workspaceId: "w1", channel: "b2b" },
      { id: "merge" },
    ],
    [
      "checkout",
      () => cart.checkout(order),
      "mutation Checkout",
      {
        workspaceId: "w1",
        channel: "b2b",
        customerEmail: "buyer@example.com",
        poNumber: "PO-1",
        customerNote: "ring twice",
        customFields: { gift: true },
        shippingAddress: null,
        expectedTotal: 2485,
      },
      { id: "checkout" },
    ],
    [
      "findBySku",
      () => cart.findBySku("product", "BRG-1", "pl"),
      "query ProductBySku",
      { workspaceId: "w1", modelSlug: "product", sku: "BRG-1", locale: "pl" },
      [{ id: "match" }],
    ],
  ])(
    "%s sends its document, the channel it declares and its input, and returns the answer",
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
