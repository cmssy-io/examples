import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { expect, it, vi } from "vitest";
import { copyFor } from "@/lib/shop-copy";
import { registerAction, signInAction } from "./auth";

const auth = vi.hoisted(() => ({ signIn: vi.fn(), register: vi.fn() }));
const resolveSiteLocales = vi.hoisted(() => vi.fn());

vi.mock("@/lib/cmssy/cart-cookie", () => ({ clearCartToken: vi.fn() }));
vi.mock("@/lib/cmssy/session", () => ({
  clearSession: vi.fn(),
  readSession: vi.fn(),
  writeSession: vi.fn(),
}));
vi.mock("@/services/auth", () => auth);
vi.mock("@/services/site", () => ({ resolveSiteLocales }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-cmssy-locale": "pl" }),
}));

const copy = copyFor("pl");
const cause = new CmssyGraphqlError("cmssy: request error", [
  { message: "Too many attempts.", extensions: { code: "TOO_MANY_REQUESTS" } },
]);

it.each([
  [new CmssyError("RATE_LIMITED", cause.message, cause), copy.tooManyAttempts],
  [new CmssyError("NETWORK_ERROR", "fetch failed"), copy.shopNotAnswering],
] as const)(
  "returns localized auth failures for %s",
  async (error, message) => {
    auth.signIn.mockRejectedValue(error);
    auth.register.mockRejectedValue(error);
    const expected = { ok: false, message };

    expect(await signInAction("ada", "wrong")).toEqual(expected);
    expect(await registerAction("ada", "wrong", {})).toEqual(expected);
    expect(resolveSiteLocales).not.toHaveBeenCalled();
  },
);
