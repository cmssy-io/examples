import { responsiveImage } from "../lib/responsive-image";
import { useRef, useState, useEffect } from "react";
import { Link } from "react-router";
import {
  useLocalePath,
  useShopCopy,
  useShopLocale,
} from "../components/shop/locale-ui";
import { fill } from "../lib/shop-copy";
import type { MegaCategory, MenuPreview } from "./load-mega";
import styles from "./site-header.module.css";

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
  const activeLink = useRef<HTMLAnchorElement>(null);
  const panelLink = useRef<HTMLAnchorElement>(null);
  const active = categories[activeIndex] ?? categories[0];
  const { locale } = useShopLocale();
  const [preview, setPreview] = useState<{
    key: string;
    data: MenuPreview;
  } | null>(null);
  const key =
    active && new URLSearchParams({ locale, category: active.id }).toString();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/menu?" + key, {
          signal: controller.signal,
        });
        if (response.ok) setPreview({ key, data: await response.json() });
      } catch {
        // Category links remain available if the optional preview fails.
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key]);
  if (!active) return null;
  const current = preview?.key === key ? preview?.data : null;
  const featured = current?.lines[0];
  const image = active.image ?? current?.image;

  return (
    <>
      <div className={styles.megaInner}>
        <div className={styles.megaRail}>
          {categories.map((category, index) => (
            <Link
              key={category.id}
              ref={category === active ? activeLink : null}
              aria-keyshortcuts="ArrowRight"
              onKeyDown={(event) => {
                if (
                  event.key !== "ArrowRight" ||
                  !panelLink.current?.getClientRects().length
                )
                  return;
                event.preventDefault();
                onActivate(index);
                panelLink.current.focus();
              }}
              to={localePath(`/c/${category.slug}`)}
              className={`${styles.railItem} ${
                index === activeIndex ? styles.railItemActive : ""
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
          ))}
        </div>

        <div
          className={styles.megaBody}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              activeLink.current?.focus();
            }
          }}
        >
          <div className={styles.megaHead}>
            <span className={styles.megaTitle}>{active.name}</span>
            <Link
              to={localePath(`/c/${active.slug}`)}
              ref={panelLink}
              className={styles.megaViewAll}
              onClick={onClose}
            >
              {current
                ? fill(copy.viewAllSkus, { count: current.count })
                : copy.allProducts}{" "}
              →
            </Link>
          </div>

          <div className={styles.megaLines}>
            {current?.lines.map((line) => (
              <Link
                key={line.slug}
                to={localePath(`/p/${line.slug}`)}
                className={styles.megaLine}
                onClick={onClose}
              >
                {line.title}
              </Link>
            ))}
          </div>

          {current && current.brands.length > 0 ? (
            <>
              <span className={styles.megaLabel}>{copy.topBrands}</span>
              <div className={styles.megaBrands}>
                {current.brands.map((brand) => (
                  <Link
                    key={brand.id}
                    to={localePath(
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
            {image ? <img {...responsiveImage(image, "112px")} alt="" /> : active.code}
          </span>
          {featured ? (
            <>
              <span className={styles.megaLabel}>{copy.featured}</span>
              <span className={styles.megaFeaturedName}>{featured.title}</span>
              <span className={styles.megaFeaturedText}>
                {fill(copy.featuredBlurb, { name: active.name })}
              </span>
              <Link
                to={localePath(`/p/${featured.slug}`)}
                className={styles.megaFeaturedButton}
                onClick={onClose}
              >
                {fill(copy.browseCategory, { name: active.name })}
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
