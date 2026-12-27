import { describe, expect, it } from "vitest";
import { MEDIA_TRANSFORM_WIDTHS } from "@cmssy/types";
import { responsiveImage } from "./responsive-image";

const host = "https://assets.cmssy.io";

describe("responsiveImage", () => {
  it("uses the same width in the URL and the srcset descriptor", () => {
    const src = host + "/shop/blue%20box.PNG";
    const image = responsiveImage(src, "42px");
    expect(image.sizes).toBe("42px");
    expect(image.src).toContain("/cdn-cgi/image/format=auto,width=800,");
    expect(image.srcSet?.split(", ")).toEqual(
      MEDIA_TRANSFORM_WIDTHS.map((w) =>
        expect.stringContaining(`width=${w},fit=scale-down,quality=80,gravity=auto/shop/blue%20box.PNG ${w}w`),
      ),
    );
    expect(responsiveImage(image.src, "42px")).toEqual({ src: image.src });
  });

  it.each([
    "/local.png",
    "https://assets.cmssy.io.example.org/image.jpg",
    host + "/photo.jpg?token=abc",
    host + "/clip.gif",
    host + "/logo.svg",
    host + "/cdn-cgi/image/width=400/crop.webp",
  ])("passes through %s", (src) => {
    expect(responsiveImage(src, "50vw")).toEqual({ src });
  });
});
