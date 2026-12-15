import { Action } from "./action";
import { fields, type BlockProps } from "@cmssy/react";

export const promoStripProps = {
  text: fields.text({ label: "Text", required: true }),
  linkText: fields.text({ label: "Link text" }),
  linkUrl: fields.link({ label: "Link URL" }),
};

export function PromoStrip({
  content,
  context,
}: BlockProps<typeof promoStripProps>) {
  const pl = context?.locale.current === "pl";
  return (
    <aside className="strip">
      <span>{content.text}</span>
      <Action href={content.linkUrl} label={content.linkText} pl={pl} />
    </aside>
  );
}
