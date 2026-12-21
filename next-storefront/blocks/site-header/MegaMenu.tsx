"use client";

import Link from "next/link";
import { menuPreviewAction } from "@/lib/actions/prices";
import { Fragment, useState, useEffect } from "react";
import { ProductImage } from "@/components/shop/ui/product-image";
import {
  useShopLocale,
  useLocalePath,
  useShopCopy,
} from "@/components/shop/locale-ui";
import { fill } from "@/lib/shop-copy";
import type { MegaCategory } from "./load-mega";
import styles from "./SiteHeader.module.css";

export function MegaMenu({
  categories,
  activeIndex,
  onActivate,
  onClose,
}: {
  categories: MegaCategory[];
  activeIndex: number;
  onActivate: (index: number) => void;
  onClose: () => void;
}) {
  const localePath = useLocalePath();
  const copy = useShopCopy();
  const selected = categories[activeIndex] ? activeIndex : 0;
  const active = categories[selected];
  const { locale } = useShopLocale();
  const id = active?.id;
  const [preview, setPreview] =
    useState<Awaited<ReturnType<typeof menuPreviewAction>>>(null);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      menuPreviewAction(id, locale)
        .then((result) => {
          if (!cancelled) setPreview(result);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, locale]);
  if (!active) return null;
  const data =
    preview?.id === id && preview?.locale === locale ? preview : null;
  const featured = data?.lines[0];
  const image = data?.image ?? active.image;

  const panel = (
    <>
      <div className={styles.megaBody}>
        <div className={styles.megaHead}>
          <span className={styles.megaTitle}>{active.name}</span>
          <Link
            href={localePath(`/c/${active.slug}`)}
            className={styles.megaViewAll}
            onClick={onClose}
          >
            {data
              ? fill(copy.viewAllSkus, { count: data.count })
              : copy.allProducts}{" "}
            →
          </Link>
        </div>

        <div className={styles.megaLines}>
          {data?.lines.map((line) => (
            <Link
              key={line.slug}
              href={localePath(line.path)}
              className={styles.megaLine}
              onClick={onClose}
            >
              {line.title}
            </Link>
          ))}
        </div>

        {data && data.brands.length > 0 ? (
          <>
            <span className={styles.megaLabel}>{copy.topBrands}</span>
            <div className={styles.megaBrands}>
              {data.brands.map((brand) => (
                <Link
                  key={brand.id}
                  href={localePath(
                    `/c/${active.slug}?brand=${encodeURIComponent(brand.slug)}`,
                  )}
                  className={styles.megaBrand}
                  onClick={onClose}
                >
                  {brand.name}
                </Link>
              ))}
            </div>
          </>
        ) : null}
      </div>

      <div className={styles.megaFeatured}>
        <span className={styles.megaThumb} aria-hidden>
          {image ? (
            <ProductImage src={image} code={active.code} sizes="240px" />
          ) : (
            active.code
          )}
        </span>
        <span className={styles.megaLabel}>{copy.featured}</span>
        {featured ? (
          <>
            <span className={styles.megaFeaturedName}>{featured.title}</span>
            <span className={styles.megaFeaturedText}>
              {fill(copy.featuredBlurb, { name: active.name })}
            </span>
            <Link
              href={localePath(featured.path)}
              className={styles.megaFeaturedButton}
              onClick={onClose}
            >
              {copy.viewProduct}
            </Link>
          </>
        ) : null}
      </div>
    </>
  );

  // Keep the panel directly after its category in the tab order.
  return (
    <div className={styles.mega}>
      <div
        className={styles.megaInner}
        style={{
          gridTemplateRows: `repeat(${categories.length}, max-content) 1fr`,
        }}
      >
        {categories.map((category, index) => (
          <Fragment key={category.id}>
            <Link
              href={localePath(`/c/${category.slug}`)}
              className={`${styles.railItem} ${
                index === selected ? styles.railItemActive : ""
              }`}
              onMouseEnter={() => onActivate(index)}
              onFocus={() => onActivate(index)}
              onClick={onClose}
            >
              <span className={styles.railName}>
                <span className={styles.railCode}>{category.code}</span>
                {category.name}
              </span>
              <span className={styles.railArrow} aria-hidden>
                ›
              </span>
            </Link>
            {index === selected && panel}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
