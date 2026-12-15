import { ProductTile } from "../catalog";
import { fields, type BlockProps } from "@cmssy/react";
import { CATEGORY_MODEL } from "../services/catalog-models";
import type { Product } from "../services/catalog";

export const productGridProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Popular lines" }),
  category: fields.relation({
    label: "Category",
    model: CATEGORY_MODEL,
    helperText: "Leave empty to pull from the whole catalog",
  }),
  sort: fields.select({
    label: "Sort",
    options: ["title_asc", "price_asc", "price_desc"],
    defaultValue: "title_asc",
  }),
  limit: fields.number({ label: "Products shown", defaultValue: 8 }),
};

export function ProductGrid({
  content,
  data,
}: BlockProps<typeof productGridProps, { items: Product[] }>) {
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className="wrap section">
      {content.heading ? <h2>{content.heading}</h2> : null}
      <div className="products">
        {items.map((item) => (
          <ProductTile key={item.id} item={item} />
        ))}
      </div>
    </section>
  );
}
