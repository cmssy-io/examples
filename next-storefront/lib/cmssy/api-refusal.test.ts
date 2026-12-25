import { describe, expect, it } from "vitest";
import { CmssyError, CmssyGraphqlError } from "@cmssy/core";
import { apiRefusal } from "./api-refusal";

const refused = new CmssyGraphqlError("Order not found", [
  { message: "Order not found", extensions: { code: "NOT_FOUND" } },
]);

describe("apiRefusal", () => {
  it("finds the answer of the API inside the client's error", () => {
    const error = new CmssyError("NOT_FOUND", refused.message, refused);

    expect(apiRefusal(error)).toBe(refused);
  });

  it("is not fooled by a failure with the same code that the API never sent", () => {
    const error = new CmssyError("NOT_FOUND", "cmssy: workspace unavailable");

    expect(apiRefusal(error)).toBeNull();
  });

  it("takes a bare GraphQL error and no other error", () => {
    expect(apiRefusal(refused)).toBe(refused);
    expect(apiRefusal(new Error("network down"))).toBeNull();
  });
});
