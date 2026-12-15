import { Action } from "./action";
import { fields, type BlockProps } from "@cmssy/react";

export const ctaBannerProps = {
  heading: fields.text({ label: "Heading", required: true }),
  text: fields.textarea({ label: "Text" }),
  primaryButtonText: fields.text({ label: "Primary button text" }),
  primaryButtonUrl: fields.link({ label: "Primary button URL" }),
  secondaryButtonText: fields.text({ label: "Secondary button text" }),
  secondaryButtonUrl: fields.link({ label: "Secondary button URL" }),
};

export function CtaBanner({
  content,
  context,
}: BlockProps<typeof ctaBannerProps>) {
  const pl = context?.locale.current === "pl";
  const description =
    content.primaryButtonUrl === "/quick-order"
      ? pl
        ? "Wpisz kod SKU, aby znaleźć część w katalogu."
        : "Enter the SKU to find your part in the catalog."
      : content.text;
  return (
    <section className="wrap section banner">
      <h2>{content.heading}</h2>
      {description ? <p>{description}</p> : null}
      <Action
        href={content.primaryButtonUrl}
        label={content.primaryButtonText}
        locale={context?.locale}
      />
      <Action
        href={content.secondaryButtonUrl}
        label={content.secondaryButtonText}
        locale={context?.locale}
      />
    </section>
  );
}
