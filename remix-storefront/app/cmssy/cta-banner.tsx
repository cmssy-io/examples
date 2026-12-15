import { shopActionPath } from "../lib/locale-path";
import { useShopCopy, useShopLocale } from "../components/shop/locale-ui";
import { ShopAction } from "./shop-action";
import { fields, type BlockProps } from "@cmssy/react";

import styles from "./cta-banner.module.css";

export const ctaBannerProps = {
  heading: fields.text({ label: "Heading", required: true }),
  text: fields.textarea({ label: "Text" }),
  primaryButtonText: fields.text({ label: "Primary button text" }),
  primaryButtonUrl: fields.link({ label: "Primary button URL" }),
  secondaryButtonText: fields.text({ label: "Secondary button text" }),
  secondaryButtonUrl: fields.link({ label: "Secondary button URL" }),
};

export function CtaBanner({ content }: BlockProps<typeof ctaBannerProps>) {
  const {
    heading,
    text,
    primaryButtonText,
    primaryButtonUrl,
    secondaryButtonText,
    secondaryButtonUrl,
  } = content;

  const copy = useShopCopy();
  const locales = useShopLocale();
  if (!heading) return null;
  const description =
    shopActionPath(primaryButtonUrl ?? "", locales) === "/quick-order"
      ? copy.skuHint
      : text;

  return (
    <section className={styles.banner}>
      <div>
        <h2 className={styles.heading}>{heading}</h2>
        {description ? <p className={styles.text}>{description}</p> : null}
      </div>
      {(primaryButtonText && primaryButtonUrl) ||
      (secondaryButtonText && secondaryButtonUrl) ? (
        <div className={styles.actions}>
          {primaryButtonText && primaryButtonUrl ? (
            <ShopAction
              href={primaryButtonUrl}
              className="shop-btn shop-btn-primary"
            >
              {primaryButtonText}
            </ShopAction>
          ) : null}
          {secondaryButtonText && secondaryButtonUrl ? (
            <ShopAction href={secondaryButtonUrl} className="shop-btn">
              {secondaryButtonText}
            </ShopAction>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
