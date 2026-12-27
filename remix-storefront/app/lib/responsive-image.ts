import { MEDIA_TRANSFORM_WIDTHS, mediaTransformUrl } from "@cmssy/types";

/** Only transform public originals. Preserve crops, signed URLs and animations. */
export function responsiveImage(src: string, sizes: string) {
  if (
    !src.startsWith("https://assets.cmssy.io/") ||
    /[?#]/.test(src) ||
    new URL(src).pathname.startsWith("/cdn-cgi/") ||
    !/\.(avif|jpe?g|png|webp)$/i.test(src)
  ) {
    return { src };
  }

  const at = (width: number) =>
    mediaTransformUrl(src, { width, quality: 80 }, null) ?? src;

  // These widths already match the CDN buckets, so each descriptor stays exact.
  return {
    src: at(800),
    srcSet: MEDIA_TRANSFORM_WIDTHS.map((width) => `${at(width)} ${width}w`).join(", "),
    sizes,
  };
}
