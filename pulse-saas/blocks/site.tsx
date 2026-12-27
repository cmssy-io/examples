import { defineBlock, fields, type BlockProps } from "@cmssy/react";
import Pulse from "./Pulse";
export const metadata = {
  title: "Pulse | Subscription analytics",
  description:
    "Explore recurring revenue, customer growth and churn in one dashboard.",
};
const props = {
  brand: fields.text({ label: "Brand" }),
  headline: fields.text({ label: "Headline" }),
  intro: fields.textarea({ label: "Summary" }),
  signup: fields.text({ label: "Signup URL (HTTPS)" }),
  monthly: fields.number({ label: "Monthly price in USD" }),
  annual: fields.number({ label: "Annual price in USD" }),
  questions: fields.repeater({
    label: "FAQ",
    itemLabel: "Question",
    addButtonLabel: "Add question",
    maxItems: 8,
    itemSchema: {
      question: fields.text({ label: "Question" }),
      answer: fields.textarea({ label: "Answer" }),
    },
  }),
};
function Landing({ content }: BlockProps<typeof props>) {
  return <Pulse {...content} />;
}
export const siteBlock = defineBlock({
  type: "pulse",
  label: "Pulse",
  component: Landing,
  props,
});
export function Demo() {
  return <Pulse />;
}
