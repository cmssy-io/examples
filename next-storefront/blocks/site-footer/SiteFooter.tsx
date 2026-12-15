"use client";

import Link from "next/link";
import { BrandMark } from "@/components/shop/ui/icons";
import { fields, type BlockProps } from "@cmssy/react";
import { useLocalePath } from "@/components/shop/locale-ui";
import styles from "./SiteFooter.module.css";

export const siteFooterProps = {
  brandName: fields.text({ label: "Brand name" }),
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

export default function SiteFooter({
  content,
}: BlockProps<typeof siteFooterProps>) {
  const localePath = useLocalePath();
  const columns = (content.columns ?? []).filter(
    (column) => column.links?.length,
  );

  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.columns}>
          <div className={styles.brand}>
            {content.brandName ? (
              <Link className={styles.brandName} href={localePath("/")}>
                <BrandMark />
                {content.brandName}
              </Link>
            ) : null}
            {content.brandText ? (
              <span className={styles.brandText}>{content.brandText}</span>
            ) : null}
          </div>

          {columns.map((column, index) => (
            <div key={index} className={styles.col}>
              {column.title ? (
                <p className={styles.columnTitle}>{column.title}</p>
              ) : null}
              <div className={styles.links}>
                {(column.links ?? [])
                  .filter((link) => link.label && link.url)
                  .map((link, linkIndex) => (
                    <Link
                      key={linkIndex}
                      href={
                        link.url.startsWith("/")
                          ? localePath(link.url)
                          : link.url
                      }
                      className={styles.link}
                    >
                      {link.label}
                    </Link>
                  ))}
              </div>
            </div>
          ))}
        </div>

        <div className={styles.bottom}>
          {content.note ? <span>{content.note}</span> : null}
          {content.credit ? <span>{content.credit}</span> : null}
        </div>
      </div>
    </footer>
  );
}
