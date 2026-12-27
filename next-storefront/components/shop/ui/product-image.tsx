"use client";

import { canResizeImage } from "@cmssy/next/image-loader";
import Image from "next/image";
import { useState, type CSSProperties } from "react";
import { ImagePlaceholder } from "./image-placeholder";
import styles from "./image-placeholder.module.css";

export function ProductImage({
  src,
  code,
  alt,
  className,
  codeSize,
  style,
  eager = false,
  sizes = "(max-width: 760px) 46vw, (max-width: 1100px) 30vw, 23vw",
}: {
  src: string | null | undefined;
  code: string;
  alt?: string;
  className?: string;
  codeSize?: number;
  style?: CSSProperties;
  eager?: boolean;
  sizes?: string;
}) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) {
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
    <Image
      src={src}
      width={1024}
      height={1024}
      sizes={sizes}
      unoptimized={!canResizeImage(src)}
      onError={() => setFailed(src)}
      alt={alt ?? ""}
      loading={eager ? "eager" : "lazy"}
      className={[styles.img, className].filter(Boolean).join(" ")}
      style={style}
    />
  );
}
