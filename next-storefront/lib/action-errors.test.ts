import { expect, it } from "vitest";
import { actionErrorMessage, ActionResultError } from "./action-errors";
import { copyFor } from "./shop-copy";

const copy = copyFor("no");

it("hides foreign errors", () => {
  expect(
    actionErrorMessage(new Error("Failed to fetch"), copy.cartActionFailed),
  ).toBe(copy.cartActionFailed);
});

it("shows the server result", () => {
  const error = new ActionResultError("Sold out");
  expect(actionErrorMessage(error, copy.cartActionFailed)).toBe("Sold out");
});
