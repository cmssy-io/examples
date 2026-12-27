import { responsiveImage } from "../../../lib/responsive-image";
import type { CSSProperties } from "react";
import { ImagePlaceholder } from "./image-placeholder";
import styles from "./image-placeholder.module.css";

export function ProductImage({
  src,
  code,
  alt,
  className,
  eager = false,
  sizes = "(max-width: 760px) 46vw, (max-width: 1100px) 30vw, 23vw",
  codeSize,
  style,
}: {
  src: string | null | undefined;
  code: string;
  alt?: string;
  eager?: boolean;
  sizes?: string;
  className?: string;
  codeSize?: number;
  style?: CSSProperties;
}) {
  if (!src) {
    return (
      <ImagePlaceholder
        code={code}
        className={className}
        codeSize={codeSize}
        style={style}
      />
    );
  }
  return (
    <img
      {...responsiveImage(src, sizes)}
      alt={alt ?? ""}
      loading={eager ? "eager" : "lazy"}
      className={[styles.img, className].filter(Boolean).join(" ")}
      style={style}
    />
  );
}
