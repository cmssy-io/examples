import { defineBlock, fields, type BlockProps } from "@cmssy/react";
import { Pulse, Hero, Dashboard, Features, Pricing, Questions } from "./Pulse";
export const metadata = {
  title: "Pulse | Subscription analytics",
  description:
    "Explore recurring revenue, customer growth and churn in one dashboard.",
};
const props = {
  brand: fields.text({ label: "Brand" }),
  headline: fields.text({ label: "Headline" }),
  intro: fields.textarea({ label: "Summary" }),
  signup: fields.text({
    label: "Signup URL (HTTPS)",
    validation: { pattern: "^https://[^/\\s?#]+[^\\s]*$" },
    helperText: "Use a full HTTPS URL or leave blank for the dashboard.",
  }),
  monthly: fields.number({
    label: "Monthly price in USD",
    validation: { min: 0, maxDecimals: 2 },
  }),
  annual: fields.number({
    label: "Annual price in USD",
    validation: { min: 0, maxDecimals: 2 },
  }),
  questions: fields.repeater({
    label: "FAQ",
    itemLabel: "Question",
    addButtonLabel: "Add question",
    maxItems: 8,
    itemSchema: {
      question: fields.text({ label: "Question", required: true }),
      answer: fields.textarea({ label: "Answer", required: true }),
    },
  }),
};
function Landing({ content }: BlockProps<typeof props>) {
  return <Pulse {...content} questions={content.questions ?? []} />;
}

const hero = {
  brand: props.brand,
  headline: props.headline,
  intro: props.intro,
  signup: props.signup,
  eyebrow: fields.text({ label: "Eyebrow" }),
};
const dashboard = { heading: fields.text({ label: "Dashboard title" }) };
const features = {
  items: fields.repeater({
    label: "Features",
    maxItems: 6,
    itemLabel: "Feature",
    addButtonLabel: "Add feature",
    itemSchema: {
      title: fields.text({ label: "Benefit", required: true }),
      detail: fields.textarea({ label: "Explanation", required: true }),
    },
  }),
};
const pricing = {
  plan: fields.text({ label: "Plan title" }),
  benefit: fields.text({ label: "Includes" }),
  monthly: props.monthly,
  annual: props.annual,
  signup: props.signup,
};
const questions = {
  heading: fields.text({ label: "FAQ title" }),
  questions: props.questions,
};
export const blocks = [
  defineBlock({
    type: "pulse-intro",
    label: "Introduction",
    props: hero,
    component: ({ content }: BlockProps<typeof hero>) => <Hero {...content} />,
  }),
  defineBlock({
    type: "pulse-chart",
    label: "Interactive dashboard",
    props: dashboard,
    component: ({ content }: BlockProps<typeof dashboard>) => (
      <Dashboard {...content} />
    ),
  }),
  defineBlock({
    type: "pulse-benefits",
    label: "Product features",
    props: features,
    component: ({ content }: BlockProps<typeof features>) => (
      <Features items={content.items ?? []} />
    ),
  }),
  defineBlock({
    type: "pulse-plan",
    label: "Subscription pricing",
    props: pricing,
    component: ({ content }: BlockProps<typeof pricing>) => (
      <Pricing {...content} />
    ),
  }),
  defineBlock({
    type: "pulse-faq",
    label: "Questions",
    props: questions,
    component: ({ content }: BlockProps<typeof questions>) => (
      <Questions {...content} questions={content.questions ?? []} />
    ),
  }),
  defineBlock({
    type: "pulse",
    label: "Pulse (complete page)",
    component: Landing,
    props,
  }),
];
export function Demo() {
  return <Pulse />;
}
