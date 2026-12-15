import { fields, type BlockProps } from "@cmssy/react";

export const proseProps = {
  body: fields.richText({ label: "Body" }),
};

export function Prose({
  data,
}: BlockProps<typeof proseProps, { html: string }>) {
  if (!data?.html) return null;
  return (
    <div
      className="wrap section prose"
      dangerouslySetInnerHTML={{ __html: data.html }}
    />
  );
}
