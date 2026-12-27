import { defineBlock, fields, mediaUrl, type BlockProps } from "@cmssy/react";
import Store from "./Store";
export const metadata = {
  title: "Forma | Furniture & lighting",
  description:
    "A considered selection of furniture and lighting for everyday spaces.",
};
const props = {
  brand: fields.text({ label: "Store name" }),
  title: fields.text({ label: "Headline" }),
  intro: fields.textarea({ label: "Collection introduction" }),
  hero: fields.media({ label: "Cover photograph" }),
  pickup: fields.text({ label: "Pickup location" }),
  products: fields.repeater({
    label: "Collection",
    maxItems: 12,
    itemLabel: "Product",
    addButtonLabel: "Add product",
    itemSchema: {
      name: fields.text({ label: "Name", required: true }),
      record: fields.text({ label: "Cmssy product record ID", required: true }),
      price: fields.number({ label: "Gross price in EUR", required: true }),
      photo: fields.media({ label: "Photo" }),
      detail: fields.textarea({ label: "Materials and dimensions" }),
    },
  }),
};
function Collection({ content, context }: BlockProps<typeof props>) {
  return (
    <Store
      preview={context?.isPreview || process.env.CMSSY_ENABLE_ORDERS !== "true"}
      brand={content.brand}
      title={content.title}
      intro={content.intro}
      hero={mediaUrl(content.hero)}
      pickup={content.pickup}
      products={content.products?.map((p) => ({
        name: p.name || "Untitled",
        id: p.record || "",
        price: Math.round(Number(p.price) * 100),
        image: mediaUrl(p.photo) || "",
        detail: p.detail || "",
      }))}
    />
  );
}
export const siteBlock = defineBlock({
  type: "forma",
  label: "Forma",
  component: Collection,
  props,
});
export function Demo() {
  return <Store />;
}
