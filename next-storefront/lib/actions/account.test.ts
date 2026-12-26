import { describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { copyFor } from "@/lib/shop-copy";

const updateMyProfile = vi.hoisted(() => vi.fn());

vi.mock("@/services/account", () => ({ updateMyProfile }));
vi.mock("@/lib/cmssy/cart-cookie", () => ({ clearCartToken: vi.fn() }));
vi.mock("@/lib/cmssy/session", () => ({
  clearSession: vi.fn(),
  writeSession: vi.fn(),
}));

vi.mock("@/lib/locale", () => ({ actionCopy: async () => copyFor("no") }));

const { updateProfileAction } = await import("./account");

const fields = { phone: "not a number" };

describe("updateProfileAction", () => {
  it("shows the member why the API refused the change", async () => {
    const message = "Phone is not a phone number";
    updateMyProfile.mockRejectedValue(
      new CmssyError(
        "BAD_USER_INPUT",
        message,
        new CmssyGraphqlError(message, [
          { message, extensions: { code: "BAD_USER_INPUT" } },
        ]),
      ),
    );

    expect(await updateProfileAction(fields)).toEqual({
      ok: false,
      message: "Phone is not a phone number",
    });
  });

  it("returns localized copy when the API is unavailable", async () => {
    const down = new CmssyError(
      "UNAVAILABLE",
      "cmssy: request failed with 503",
    );
    updateMyProfile.mockRejectedValue(down);

    expect(await updateProfileAction(fields)).toEqual({
      ok: false,
      message: copyFor("no").shopNotAnswering,
    });
  });
});
