import {
  defineBlock,
  fields,
  mediaAlt,
  mediaUrl,
  type BlockProps,
} from "@cmssy/react";
import {
  projectRows,
  projectLimit,
  cleanText,
  coverDescription,
} from "@/lib/content";
import Portfolio, {
  DemoPortfolio,
  Intro,
  Projects,
  About,
  Contact,
} from "./Portfolio";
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
    maxItems: projectLimit,
    itemSchema: {
      title: fields.text({ label: "Project title", required: true }),
      category: fields.text({ label: "Discipline" }),
      cover: fields.media({ acceptedTypes: ["image"], label: "Cover image" }),
      coverAlt: fields.text({ label: "Cover description" }),
      brief: fields.textarea({ label: "Brief" }),
      scope: fields.text({ label: "Deliverables" }),
      wordmark: fields.text({ label: "Cover typography" }),
      story: fields.textarea({ label: "Case study" }),
    },
  }),
};
function readWork(content: BlockProps<typeof props>["content"]) {
  return projectRows(content.work).map((p) => ({
    ...p,
    image: p.cover?.type === "image" ? mediaUrl(p.cover) || "" : "",
    alt: coverDescription(p.cover?.altText, p.coverAlt, mediaAlt(p.cover)),
    story: cleanText(p.story) || "",
    brief: cleanText(p.brief),
    scope: cleanText(p.scope),
    wordmark: cleanText(p.wordmark),
  }));
}
const intro = { name: props.name, city: props.city, intro: props.intro };
const about = { city: props.city, about: props.about };
const contact = { email: props.email };
const work = { work: props.work };
export const blocks = [
  defineBlock({
    type: "folio-intro",
    label: "Studio introduction",
    props: intro,
    component: ({ content }: BlockProps<typeof intro>) => (
      <Intro {...content} />
    ),
  }),
  defineBlock({
    type: "folio-work",
    label: "Case studies",
    props: work,
    component: ({ content }: BlockProps<typeof work>) => (
      <Projects work={readWork(content)} />
    ),
  }),
  defineBlock({
    type: "folio-about",
    label: "About",
    props: about,
    component: ({ content }: BlockProps<typeof about>) => (
      <About {...content} />
    ),
  }),
  defineBlock({
    type: "folio-contact",
    label: "Contact",
    props: contact,
    component: ({ content }: BlockProps<typeof contact>) => (
      <Contact {...content} />
    ),
  }),
  defineBlock({
    type: "folio",
    label: "Folio (complete page)",
    props,
    component: ({ content }: BlockProps<typeof props>) => (
      <Portfolio {...content} work={readWork(content)} />
    ),
  }),
];
export function Demo() {
  return <DemoPortfolio />;
}
