import { describe, expect, it } from "vitest";
import {
  productRedirect,
  productUrl,
  requestedProductSlug,
} from "./product-route";

const CANONICAL = "/catalog/parts/bearings/skf-6204";

function redirect(
  segments: string[],
  overrides: Partial<Parameters<typeof productRedirect>[0]> = {},
) {
  return productRedirect({
    segments,
    canonical: CANONICAL,
    query: {},
    locale: "en",
    defaultLocale: "en",
    ...overrides,
  });
}

describe("the product's slug in /catalog/...", () => {
  it("is the last segment, decoded", () => {
    expect(requestedProductSlug(["parts", "bearings", "skf-6204"])).toBe(
      "skf-6204",
    );
    expect(requestedProductSlug(["%C5%82o%C5%BCysko"])).toBe("łożysko");
  });

  it("survives a segment that is not valid percent-encoding", () => {
    expect(requestedProductSlug(["100%"])).toBe("100%");
  });
});

describe("a request for /catalog/...", () => {
  it("stays where it is on the canonical path", () => {
    expect(redirect(["parts", "bearings", "skf-6204"])).toBeNull();
  });

  it("stays where it is whether the segments arrive encoded or decoded", () => {
    const canonical = "/catalog/%C5%82o%C5%BCyska/skf-6204";

    expect(redirect(["łożyska", "skf-6204"], { canonical })).toBeNull();
    expect(
      redirect(["%C5%82o%C5%BCyska", "skf-6204"], { canonical }),
    ).toBeNull();
  });

  it("moves to the canonical path from a shorter, a longer and a wrong one", () => {
    expect(redirect(["skf-6204"])).toBe(CANONICAL);
    expect(redirect(["bearings", "skf-6204"])).toBe(CANONICAL);
    expect(redirect(["old", "parts", "bearings", "skf-6204"])).toBe(CANONICAL);
    expect(redirect(["parts", "seals", "skf-6204"])).toBe(CANONICAL);
  });

  it("keeps the visitor's language on the way", () => {
    expect(redirect(["skf-6204"], { locale: "pl" })).toBe(`/pl${CANONICAL}`);
  });

  it("keeps the query string, repeated keys included", () => {
    expect(
      redirect(["skf-6204"], {
        locale: "pl",
        query: { preview: "1", tag: ["a", "b c"], empty: undefined },
      }),
    ).toBe(`/pl${CANONICAL}?preview=1&tag=a&tag=b+c`);
  });
});

describe("the address /p/<slug> redirects to", () => {
  it("is the canonical path in the visitor's language with the query kept", () => {
    expect(productUrl(CANONICAL, {}, "en", "en")).toBe(CANONICAL);
    expect(productUrl(CANONICAL, { variant: "v-1" }, "pl", "en")).toBe(
      `/pl${CANONICAL}?variant=v-1`,
    );
  });
});
