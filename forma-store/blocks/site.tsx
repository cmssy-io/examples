import { defineBlock, fields, mediaUrl, type BlockProps } from "@cmssy/react";
import { Rooms, Studio } from "./Rooms";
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
  heading: fields.text({ label: "Collection title" }),
  products: fields.repeater({
    label: "Collection",
    maxItems: 12,
    itemLabel: "Product",
    addButtonLabel: "Add product",
    itemSchema: {
      name: fields.text({ label: "Name", required: true }),
      category: fields.text({ label: "Category" }),
      record: fields.text({ label: "Cmssy product record ID", required: true }),
      price: fields.number({ label: "Gross price in EUR", required: true }),
      photo: fields.media({ label: "Photo" }),
      detail: fields.textarea({ label: "Materials and dimensions" }),
    },
  }),
};
const roomProps = {
  brand: props.brand,
  title: props.title,
  intro: props.intro,
  hero: props.hero,
};
const shopProps = {
  heading: props.heading,
  products: props.products,
  pickup: props.pickup,
};
const studioProps = {
  brand: props.brand,
  pickup: props.pickup,
  story: fields.textarea({ label: "Studio story" }),
  image: fields.media({ label: "Studio photograph" }),
};
function Hero({ content }: BlockProps<typeof roomProps>) {
  return <Rooms {...content} hero={mediaUrl(content.hero)} />;
}
function About({ content }: BlockProps<typeof studioProps>) {
  return <Studio {...content} image={mediaUrl(content.image)} />;
}
function Collection({ content, context }: BlockProps<typeof shopProps>) {
  return (
    <Store
      preview={context?.isPreview || process.env.CMSSY_ENABLE_ORDERS !== "true"}
      heading={content.heading}
      pickup={content.pickup}
      products={content.products?.map((p) => ({
        category: p.category || "Objects",
        name: p.name || "Untitled",
        id: p.record || "",
        price: Math.round(Number(p.price) * 100),
        image: mediaUrl(p.photo) || "",
        detail: p.detail || "",
      }))}
    />
  );
}
function Legacy(p: BlockProps<typeof props>) {
  return (
    <>
      <Hero {...p} />
      <Collection {...p} />
      <Studio {...p.content} />
    </>
  );
}
export const blocks = [
  defineBlock({
    type: "forma-rooms",
    label: "Room gallery",
    props: roomProps,
    component: Hero,
  }),
  defineBlock({
    type: "forma-shop",
    label: "Collection and bag",
    props: shopProps,
    component: Collection,
  }),
  defineBlock({
    type: "forma-studio",
    label: "Studio story",
    props: studioProps,
    component: About,
  }),
  defineBlock({
    type: "forma",
    label: "Forma (complete page)",
    props,
    component: Legacy,
  }),
];
export function Demo() {
  return (
    <>
      <Rooms />
      <Store />
      <Studio />
    </>
  );
}
