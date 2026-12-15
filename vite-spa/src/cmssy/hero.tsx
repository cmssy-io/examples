import { Action } from "./action";
import { fields, mediaUrl, type BlockProps } from "@cmssy/react";

export const heroProps = {
  badgeText: fields.text({ label: "Badge" }),
  heading: fields.text({ label: "Heading", required: true }),
  headingHighlight: fields.text({ label: "Heading highlight" }),
  subheading: fields.textarea({ label: "Subheading" }),
  primaryButtonText: fields.text({ label: "Primary button text" }),
  primaryButtonUrl: fields.link({ label: "Primary button URL" }),
  secondaryButtonText: fields.text({ label: "Secondary button text" }),
  secondaryButtonUrl: fields.link({ label: "Secondary button URL" }),
  media: fields.media({ label: "Media (image or video)" }),
};

export function Hero({ content, context }: BlockProps<typeof heroProps>) {
  const pl = context?.locale.current === "pl";
  const mediaSrc = mediaUrl(content.media);

  return (
    <section className="wrap section lead">
      {content.badgeText ? <p>{content.badgeText}</p> : null}
      <h1>
        {content.heading}
        {content.headingHighlight ? <em>{content.headingHighlight}</em> : null}
      </h1>
      {content.subheading ? <p>{content.subheading}</p> : null}
      <Action
        href={content.primaryButtonUrl}
        label={content.primaryButtonText}
        pl={pl}
      />
      <Action
        href={content.secondaryButtonUrl}
        label={content.secondaryButtonText}
        pl={pl}
      />
      {mediaSrc ? <img src={mediaSrc} alt="" /> : null}
    </section>
  );
}
