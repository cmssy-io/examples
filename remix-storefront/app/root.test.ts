import { beforeEach, expect, it, vi } from "vitest";
import { RouterContextProvider } from "react-router";
import { loader } from "./root";
import { shopContext } from "./shop/context";

const getCart = vi.hoisted(() => vi.fn());
const names = vi.hoisted(() => vi.fn());
vi.mock("./services/cart", () => ({ getCart }));
vi.mock("./services/catalog", () => ({ localizedProductNames: names }));
vi.mock("./services/site", () => ({
  fetchShopSettings: async () => ({ currency: "PLN" }),
  resolveSiteLocales: async () => ({
    defaultLocale: "en",
    locales: ["en", "pl"],
  }),
}));

const items = [{ recordId: "p" }];
beforeEach(() => {
  getCart.mockResolvedValue({ items });
  names.mockReset().mockResolvedValue({ p: "Łożysko" });
});

function page(locale = "pl") {
  const url = new URL(
    locale === "en" ? "/cart" : "/pl/cart",
    "https://shop.test",
  );
  const context = new RouterContextProvider();
  context.set(shopContext, {
    cartToken: "token",
    visitorAddress: null,
    cookies: new Map(),
  });
  return loader({
    context,
    request: new Request(url),
    url,
    pattern: "/",
    params: {},
  });
}

it("loads names for the displayed guest cart", async () => {
  expect((await page()).productNames).toEqual({ p: "Łożysko" });
  expect(names).toHaveBeenCalledWith("pl", ["p"]);
});

it("skips names in the default locale", async () => {
  expect((await page("en")).productNames).toEqual({});
  expect(names).not.toHaveBeenCalled();
});

it("skips names for empty carts", async () => {
  getCart.mockResolvedValue({ items: [] });
  expect((await page()).productNames).toEqual({});
  expect(names).not.toHaveBeenCalled();
});

it("skips names for discarded carts", async () => {
  getCart.mockResolvedValue({ items, userId: "member" });
  expect(await page()).toMatchObject({ cart: null, productNames: {} });
  expect(names).not.toHaveBeenCalled();
});

it("keeps the cart when names fail", async () => {
  names.mockRejectedValue(new Error("offline"));
  expect(await page()).toMatchObject({ cart: { items }, productNames: {} });
});
