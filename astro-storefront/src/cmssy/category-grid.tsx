import { fields, type BlockProps } from "@cmssy/react";
import { CmssyLink } from "../components/cmssy-link";
import type { MegaCategory } from "./load-mega";
import { ProductImage } from "../components/shop/ui/product-image";
import { ArrowIcon } from "../components/shop/ui/icons";
import { useShopCopy } from "../components/shop/locale-ui";
import styles from "./category-grid.module.css";

export const categoryGridProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Shop by category" }),
};

export function CategoryGrid({
  content,
  data,
}: BlockProps<
  typeof categoryGridProps,
  { items: Pick<MegaCategory, "id" | "name" | "slug" | "code" | "image">[] }
>) {
  const items = data?.items ?? [];
  const copy = useShopCopy();
  if (items.length === 0) return null;

  return (
    <section className={styles.section}>
      <div className={styles.top}>
        {content.heading && <h2>{content.heading}</h2>}
        <CmssyLink href="/c/all">
          {copy.allProducts}
          <ArrowIcon />
        </CmssyLink>
      </div>
      <div className={styles.grid}>
        {items.map((category) => (
          <CmssyLink
            key={category.id}
            href={`/c/${category.slug}`}
            className={styles.card}
          >
            <div className={styles.visual}>
              <ProductImage
                src={category.image}
                sizes="(max-width: 720px) 46vw, (max-width: 1020px) 31vw, 23vw"
                code={category.code || ""}
                className={styles.image}
              />
            </div>
            <strong>{category.name}</strong>
          </CmssyLink>
        ))}
      </div>
    </section>
  );
}
