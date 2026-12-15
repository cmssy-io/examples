import { catalogLink } from "../lib/links";
import { Icon } from "../icons";
import { fields, type BlockProps } from "@cmssy/react";
import type { Category } from "../services/catalog";

export const categoryGridProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Shop by category" }),
};

export function CategoryGrid({
  content,
  data,
}: BlockProps<typeof categoryGridProps, { items: Category[] }>) {
  const items = data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className="wrap section">
      {content.heading ? <h2>{content.heading}</h2> : null}
      <div className="categories">
        {items.map((item) => (
          <a key={item.id} href={catalogLink(item.slug)}>
            {item.image && <img src={item.image} alt="" loading="lazy" />}
            <strong>{item.name}</strong>
            <Icon name="arrow" />
          </a>
        ))}
      </div>
    </section>
  );
}
