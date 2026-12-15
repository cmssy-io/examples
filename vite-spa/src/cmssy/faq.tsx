import { fields, type BlockProps } from "@cmssy/react";

export const faqProps = {
  heading: fields.text({ label: "Heading", defaultValue: "Questions" }),
  items: fields.repeater({
    label: "Questions",
    itemLabel: "Question",
    addButtonLabel: "Add question",
    maxItems: 10,
    itemSchema: {
      question: fields.text({ label: "Question", required: true }),
      answer: fields.textarea({ label: "Answer" }),
    },
  }),
};

export function Faq({ content }: BlockProps<typeof faqProps>) {
  const items = content.items ?? [];
  if (items.length === 0) return null;

  return (
    <section className="wrap section faq">
      {content.heading ? <h2>{content.heading}</h2> : null}
      <div>
        {items.map((item, index) => (
          <details key={index}>
            <summary>{item.question}</summary>
            {item.answer ? <p>{item.answer}</p> : null}
          </details>
        ))}
      </div>
    </section>
  );
}
