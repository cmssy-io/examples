import { useState } from "react";
import type { ProductMedia } from "../../services/catalog";
import { Badge } from "./ui/badge";
import { ProductImage } from "./ui/product-image";
import styles from "./product-detail.module.css";

export function ProductGallery({
  images,
  code,
  alt,
  outOfStock,
  outOfStockLabel,
  video,
}: {
  images: string[];
  code: string;
  alt: string;
  outOfStock?: boolean;
  outOfStockLabel?: string;
  video?: ProductMedia | null;
}) {
  const [active, setActive] = useState(0);
  const current = images[active];

  return (
    <div className={styles.gallery}>
      <div className={styles.galleryMain}>
        {outOfStock ? (
          <span className={styles.heroBadge}>
            <Badge variant="destructive">{outOfStockLabel}</Badge>
          </span>
        ) : null}
        <ProductImage
          src={current}
          sizes="(max-width: 900px) 100vw, 50vw"
          code={code}
          alt={alt}
          className={styles.heroImg}
          codeSize={72}
        />
      </div>
      {images.length > 1 ? (
        <div className={styles.thumbs}>
          {images.map((src, index) => (
            <button
              key={src}
              type="button"
              className={`${styles.thumb} ${
                index === active ? styles.thumbActive : ""
              }`}
              onClick={() => setActive(index)}
              aria-label={`${alt} - view ${index + 1}`}
            >
              <ProductImage src={src} sizes="64px" code={code} className={styles.thumbImg} />
            </button>
          ))}
        </div>
      ) : null}
      {video ? (
        <video
          className={styles.video}
          controls
          preload="metadata"
          playsInline
          src={video.url}
          aria-label={video.alt ?? alt}
        />
      ) : null}
    </div>
  );
}
