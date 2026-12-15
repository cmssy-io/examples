"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { fields, type BlockProps } from "@cmssy/react";
import { useLocalePath, useShopCopy } from "@/components/shop/locale-ui";
import { ArrowIcon, ChevronIcon } from "@/components/shop/ui/icons";
import { ProductImage } from "@/components/shop/ui/product-image";
import type { MegaCategory } from "../site-header/load-mega";
import styles from "./CategoryGrid.module.css";

export const categoryGridProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Shop by category" }),
};

type Tile = Pick<MegaCategory, "id" | "slug" | "name" | "image" | "code">;

export default function CategoryGrid({
  content,
  data,
}: BlockProps<typeof categoryGridProps, { items: Tile[] }>) {
  const items = data?.items ?? [];
  const path = useLocalePath();
  const copy = useShopCopy();
  const rail = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ first: true, last: false });

  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    function measure() {
      if (!node) return;
      setEdges({
        first: node.scrollLeft < 1,
        last: node.scrollWidth - node.clientWidth - node.scrollLeft < 1,
      });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      node.removeEventListener("scroll", measure);
    };
  }, [items.length]);

  if (!items.length) return null;

  return (
    <section className={styles.section}>
      <div className={styles.top}>
        {content.heading && <h2>{content.heading}</h2>}
        <Link href={path("/c/all")}>
          {copy.allProducts}
          <ArrowIcon />
        </Link>
        {!(edges.first && edges.last) && (
          <div className={styles.controls}>
            <button
              type="button"
              disabled={edges.first}
              aria-label={copy.previous}
              onClick={() =>
                rail.current?.scrollBy({ left: -rail.current.clientWidth })
              }
            >
              <ChevronIcon />
            </button>
            <button
              type="button"
              disabled={edges.last}
              aria-label={copy.next}
              onClick={() =>
                rail.current?.scrollBy({ left: rail.current.clientWidth })
              }
            >
              <ChevronIcon />
            </button>
          </div>
        )}
      </div>
      <div className={styles.rail} ref={rail}>
        {items.map((category) => (
          <Link
            key={category.id}
            href={path(`/c/${category.slug}`)}
            className={styles.card}
          >
            <div className={styles.visual}>
              <ProductImage
                src={category.image}
                code={category.code}
                className={styles.image}
              />
            </div>
            <strong>{category.name}</strong>
          </Link>
        ))}
      </div>
    </section>
  );
}
