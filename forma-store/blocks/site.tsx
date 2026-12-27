import { defineBlock, fields, mediaUrl, type BlockProps } from "@cmssy/react";
import { Rooms, Studio } from "./Rooms";
import { catalogProducts, maxTotal, photoDescription } from "@/lib/catalog";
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
  hero: fields.media({ acceptedTypes: ["image"], label: "Cover photograph" }),
  second: fields.media({
    acceptedTypes: ["image"],
    label: "Second room photograph",
  }),
  third: fields.media({
    acceptedTypes: ["image"],
    label: "Third room photograph",
  }),
  story: fields.textarea({ label: "Studio story" }),
  image: fields.media({ acceptedTypes: ["image"], label: "Studio photograph" }),
  imageAlt: fields.text({ label: "Studio image description" }),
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
      record: fields.text({
        label: "Cmssy product record ID",
        required: true,
        validation: { pattern: "^[a-fA-F0-9]{24}$" },
        helperText: "Use a different 24-character record ID for each piece.",
      }),
      price: fields.number({
        label: "Gross price in EUR",
        required: true,
        validation: { min: 0.01, max: maxTotal / 100, maxDecimals: 2 },
      }),
      photo: fields.media({ acceptedTypes: ["image"], label: "Photo" }),
      detail: fields.textarea({ label: "Materials and dimensions" }),
    },
  }),
};
const roomProps = {
  brand: props.brand,
  title: props.title,
  intro: props.intro,
  hero: props.hero,
  second: props.second,
  third: props.third,
};
const shopProps = {
  heading: props.heading,
  products: props.products,
  pickup: props.pickup,
};
const studioProps = {
  brand: props.brand,
  pickup: props.pickup,
  story: props.story,
  image: props.image,
  imageAlt: props.imageAlt,
};
function Hero({ content }: BlockProps<typeof roomProps>) {
  return (
    <Rooms
      {...content}
      hero={mediaUrl(content.hero)}
      heroAlt={photoDescription(content.hero)}
      second={mediaUrl(content.second)}
      secondAlt={photoDescription(content.second)}
      third={mediaUrl(content.third)}
      thirdAlt={photoDescription(content.third)}
    />
  );
}
function About({ content }: BlockProps<typeof studioProps>) {
  return (
    <Studio
      {...content}
      image={mediaUrl(content.image)}
      imageAlt={photoDescription(content.image, content.imageAlt)}
    />
  );
}
function Collection({ content, context }: BlockProps<typeof shopProps>) {
  const items = Array.isArray(content.products) ? content.products : [];
  const valid = catalogProducts(items);
  return (
    <Store
      invalid={items.length !== valid.length}
      scope={JSON.stringify([
        context?.workspace?.id,
        context?.isPreview || context?.app?.preview === true,
        context?.page?.id || context?.page?.slug,
      ])}
      preview={
        context?.isPreview ||
        context?.app?.preview === true ||
        process.env.CMSSY_ENABLE_ORDERS !== "true"
      }
      heading={content.heading}
      pickup={content.pickup}
      products={valid.map((p) => ({
        category: p.category || "Objects",
        name: p.name,
        id: p.id,
        price: p.cents,
        image: mediaUrl(p.photo) || "",
        imageAlt: photoDescription(p.photo),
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
      <About {...p} />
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
