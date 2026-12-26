import { describe, expect, it, vi } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { copyFor } from "@/lib/shop-copy";

const submitForm = vi.hoisted(() => vi.fn());

vi.mock("@/services/forms", () => ({ submitForm }));

vi.mock("@/lib/locale", () => ({ actionCopy: async () => copyFor("no") }));

const { submitFormAction } = await import("./forms");

const data = { email: "ada@example.com" };

describe("submitFormAction", () => {
  it("shows the visitor why the API refused the form", async () => {
    const message = "This form is closed";
    submitForm.mockRejectedValue(
      new CmssyError(
        "BAD_USER_INPUT",
        message,
        new CmssyGraphqlError(message, [
          { message, extensions: { code: "BAD_USER_INPUT" } },
        ]),
      ),
    );

    expect(await submitFormAction("f1", data, "")).toEqual({
      ok: false,
      message: "This form is closed",
      redirectUrl: null,
    });
  });

  it("returns localized copy when the API is unavailable", async () => {
    const down = new CmssyError(
      "UNAVAILABLE",
      "cmssy: request failed with 503",
    );
    submitForm.mockRejectedValue(down);

    expect(await submitFormAction("f1", data, "")).toEqual({
      ok: false,
      message: copyFor("no").shopNotAnswering,
      redirectUrl: null,
    });
  });
});
