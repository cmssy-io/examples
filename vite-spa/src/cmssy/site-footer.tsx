import { link as hrefFor, supported } from "../lib/links";
import { fields, type BlockProps } from "@cmssy/react";

export const siteFooterProps = {
  brandName: fields.text({ label: "Brand name", defaultValue: "MACHTEC" }),
  brandText: fields.textarea({ label: "Brand text" }),
  columns: fields.repeater({
    label: "Columns",
    itemLabel: "Column",
    addButtonLabel: "Add column",
    maxItems: 4,
    itemSchema: {
      title: fields.text({ label: "Title", required: true }),
      links: fields.repeater({
        label: "Links",
        itemLabel: "Link",
        addButtonLabel: "Add link",
        itemSchema: {
          label: fields.text({ label: "Label", required: true }),
          url: fields.link({
            label: "URL",
            required: true,
            localized: false,
          }),
        },
      }),
    },
  }),
  note: fields.text({ label: "Bottom note" }),
  credit: fields.text({ label: "Bottom credit" }),
};

export function SiteFooter({
  content,
  context,
}: BlockProps<typeof siteFooterProps>) {
  const columns = (content.columns ?? [])
    .map((column) => ({
      ...column,
      links: (column.links ?? []).flatMap(({ url, label }) =>
        url &&
        label &&
        supported(url, context?.locale) &&
        hrefFor(url, context?.locale) !== "#catalog?search"
          ? [{ url, label }]
          : [],
      ),
    }))
    .filter((column) => column.links.length);
  return (
    <footer>
      <div className="wrap foot">
        <div>
          {content.brandName ? <strong>{content.brandName}</strong> : null}
          {content.brandText ? <p>{content.brandText}</p> : null}
        </div>

        {columns.map((column, index) => (
          <nav key={column.title ?? index}>
            {column.title ? <p>{column.title}</p> : null}
            <ul>
              {column.links.map((link) => (
                <li key={`${link.url}${link.label}`}>
                  <a href={hrefFor(link.url, context?.locale)}>{link.label}</a>
                </li>
              ))}
            </ul>
          </nav>
        ))}

        {content.note ? <p>{content.note}</p> : null}
        {content.credit ? <p>{content.credit}</p> : null}
      </div>
    </footer>
  );
}
