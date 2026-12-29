import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductHeading, readDemoCopy } from "./product-heading";

const parent = {} as Window;
const origin = "https://www.cmssy.com";
const data = {
  type: "cmssy:demo:copy",
  sku: "pin",
  title: "Pin <1>",
  description: "Steel & brass",
};

function read(patch = {}, from = origin, source = parent) {
  const event = { data: { ...data, ...patch }, origin: from, source };
  return readDemoCopy(event as MessageEvent, parent, "pin");
}

describe("public product preview", () => {
  it("keeps the published title in the server HTML", () => {
    const html = renderToStaticMarkup(<ProductHeading sku="pin" title="Pin & cap" />);
    expect(html).toContain(">Pin &amp; cap</h1>");
    expect(html).not.toContain("data-demo-copy");
  });

  it("selects only the two plain copy fields", () => {
    expect(read({ price: 99 })).toEqual({ title: "Pin <1>", description: "Steel & brass" });
  });

  it("checks both sender and origin", () => {
    expect(read({}, origin, {} as Window)).toBeNull();
    expect(read({}, origin + ".example.org")).toBeNull();
  });

  it.each([
    { sku: "other" }, { type: "cmssy:demo:ready" }, { title: "  " },
    { title: 11 }, { description: null }, { title: "x".repeat(101) },
    { description: "x".repeat(321) },
  ])("rejects a mismatched or invalid patch %#", (patch) => {
    expect(read(patch)).toBeNull();
  });
});
