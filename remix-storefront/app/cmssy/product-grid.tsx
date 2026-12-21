import { fields, type BlockProps } from "@cmssy/react";
import catalog from "../components/shop/catalog.module.css";
import { ProductCard } from "../components/shop/product-card";
import type { ListingProduct } from "../lib/listing";
import { CATEGORY_MODEL } from "../services/catalog-models";
import styles from "./product-grid.module.css";

export const productGridProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Popular lines" }),
  category: fields.relation({
    label: "Category",
    model: CATEGORY_MODEL,
    helperText: "Leave empty to pull from the whole catalog",
  }),
  sort: fields.select({
    label: "Sort",
    options: ["title", "price", "-price"],
    defaultValue: "title",
  }),
  limit: fields.number({ label: "Products shown (1-50)", defaultValue: 8 }),
};

export function ProductGrid({
  content,
  data,
}: BlockProps<typeof productGridProps, { items: ListingProduct[] }>) {
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className={styles.section}>
      {content.heading ? (
        <h2 className={styles.heading}>{content.heading}</h2>
      ) : null}
      <div className={catalog.grid}>
        {items.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}
