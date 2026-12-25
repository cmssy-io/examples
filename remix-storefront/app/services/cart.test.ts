import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../cmssy.config", () => ({
  cmssy: { org: "acme", workspaceSlug: "shop" },
}));

const auth = { cartToken: "cart-1", visitorAddress: null };

const cart = await import("./cart");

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
    return Response.json({
      data: { cart: { addItem: null, updateItem: null, checkout: null } },
    });
  });
  return sent;
}

function forwarded(query: string): string[] {
  const input = query.slice(query.indexOf("input:"));
  return [...input.slice(0, input.indexOf("}")).matchAll(/(\w+):\s*\$(\w+)/g)]
    .filter(([, field, variable]) => field === variable)
    .map(([, field]) => field)
    .sort();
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
