"use client";

import { useRef, useState } from "react";
import type { ProductMedia } from "@/lib/catalog";
import { useShopCopy } from "./locale-ui";
import { Badge } from "./ui/badge";
import { ArrowIcon, CloseIcon, PlusIcon } from "./ui/icons";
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
  const copy = useShopCopy();
  const [active, setActive] = useState(0);
  const viewer = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const playing = active === images.length && !!video;
  const current = images[active];
  const move = (delta: number) =>
    setActive((active + delta + images.length) % images.length);

  return (
    <div className={styles.gallery}>
      <div className={styles.galleryMain}>
        {outOfStock && (
          <span className={styles.heroBadge}>
            <Badge variant="destructive">{outOfStockLabel}</Badge>
          </span>
        )}
        {!playing && (
          <ProductImage
            src={current}
            code={code}
            alt={alt}
            className={styles.heroImg}
            eager
            sizes="(max-width: 900px) 92vw, 46vw"
            codeSize={72}
          />
        )}
        {current && (
          <button
            type="button"
            className={styles.zoom}
            aria-label={copy.zoomImage}
            onClick={() => viewer.current?.showModal()}
          >
            <PlusIcon />
          </button>
        )}
        {video && (
          <video
            ref={player}
            hidden={!playing}
            className={styles.video}
            controls
            preload="none"
            playsInline
            src={video.url}
            aria-label={video.alt ?? alt}
          />
        )}
      </div>
      {(images.length > 1 || (video && images.length > 0)) && (
        <div className={styles.thumbs}>
          {images.map((src, index) => (
            <button
              type="button"
              key={src}
              className={`${styles.thumb} ${index === active ? styles.thumbActive : ""}`}
              onClick={() => {
                player.current?.pause();
                setActive(index);
              }}
              aria-pressed={active === index}
              aria-label={`${alt} - ${index + 1}`}
            >
              <ProductImage
                src={src}
                code={code}
                sizes="64px"
                className={styles.thumbImg}
              />
            </button>
          ))}
          {video && (
            <button
              type="button"
              className={`${styles.thumb} ${playing ? styles.thumbActive : ""}`}
              aria-label={copy.productVideo}
              aria-pressed={playing}
              onClick={() => setActive(images.length)}
            >
              <svg
                aria-hidden
                width="23"
                height="23"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M6 3.5v17L21 12z" />
              </svg>
            </button>
          )}
        </div>
      )}
      <dialog
        ref={viewer}
        className={styles.viewer}
        aria-label={alt}
        onClick={(event) => {
          if (event.currentTarget === event.target) viewer.current?.close();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") move(-1);
          if (event.key === "ArrowRight") move(1);
        }}
      >
        <ProductImage
          src={current}
          code={code}
          alt={alt}
          sizes="90vw"
          className={styles.heroImg}
        />
        <button
          className={styles.close}
          type="button"
          aria-label={copy.dismiss}
          onClick={() => viewer.current?.close()}
        >
          <CloseIcon />
        </button>
        {images.length > 1 && (
          <>
            <button
              type="button"
              className={styles.prev}
              aria-label={copy.previous}
              onClick={() => move(-1)}
            >
              <ArrowIcon />
            </button>
            <button
              type="button"
              className={styles.next}
              aria-label={copy.next}
              onClick={() => move(1)}
            >
              <ArrowIcon />
            </button>
          </>
        )}
      </dialog>
    </div>
  );
}
