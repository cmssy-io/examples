import { defineBlock, fields, mediaUrl, type BlockProps } from "@cmssy/react";
import Portfolio from "./Portfolio";
export const metadata = {
  title: "Folio Studio | Independent design",
  description:
    "Selected identities, campaigns and packaging from an independent design studio.",
};
const props = {
  name: fields.text({ label: "Studio name" }),
  city: fields.text({ label: "Location" }),
  intro: fields.textarea({ label: "Positioning" }),
  email: fields.text({ label: "Contact email" }),
  about: fields.textarea({ label: "Studio biography" }),
  work: fields.repeater({
    label: "Selected work",
    itemLabel: "Project",
    addButtonLabel: "Add project",
    maxItems: 16,
    itemSchema: {
      title: fields.text({ label: "Project title", required: true }),
      category: fields.text({ label: "Discipline" }),
      cover: fields.media({ label: "Cover image" }),
      story: fields.textarea({ label: "Case study" }),
    },
  }),
};
function Studio({ content }: BlockProps<typeof props>) {
  return (
    <Portfolio
      {...content}
      work={content.work?.map((p) => ({
        title: p.title || "Project",
        category: p.category || "Design",
        image: mediaUrl(p.cover) || "",
        story: p.story || "",
      }))}
    />
  );
}
export const siteBlock = defineBlock({
  type: "folio",
  label: "Folio",
  component: Studio,
  props,
});
export function Demo() {
  return <Portfolio />;
}
