import { ShopAction } from "./shop-action";
import { CmssyLink } from "../components/cmssy-link";
import { fields, type BlockProps } from "@cmssy/react";
import {
  ArrowIcon,
  BoltIcon,
  LayersIcon,
  PlusIcon,
  QuickOrderIcon,
  TruckIcon,
} from "../components/shop/ui/icons";
import styles from "./shop-hero.module.css";

export const shopHeroProps = {
  heading: fields.text({ label: "Heading", required: true }),
  text: fields.textarea({ label: "Text" }),
  primaryButtonText: fields.text({ label: "Primary button text" }),
  primaryButtonUrl: fields.link({ label: "Primary button URL" }),
  secondaryButtonText: fields.text({ label: "Secondary button text" }),
  secondaryButtonUrl: fields.link({ label: "Secondary button URL" }),
  props: fields.repeater({
    label: "Value props",
    itemLabel: "Value prop",
    addButtonLabel: "Add value prop",
    maxItems: 4,
    itemSchema: {
      title: fields.text({ label: "Title", required: true }),
      text: fields.text({ label: "Text" }),
    },
  }),
};

export function ShopHero({
  content,
  data,
}: BlockProps<
  typeof shopHeroProps,
  { category: { name: string; slug: string } | null }
>) {
  const {
    heading,
    text,
    primaryButtonText,
    primaryButtonUrl,
    secondaryButtonText,
    secondaryButtonUrl,
  } = content;

  if (!heading) return null;

  const valueProps = (content.props ?? []).filter((prop) => prop.title);

  return (
    <section className={styles.hero} data-shop-hero>
      <div className={styles.stage}>
        <div className={styles.copy}>
          <h1 className={styles.title}>{heading}</h1>
          {text ? <p className={styles.text}>{text}</p> : null}
          {(primaryButtonText && primaryButtonUrl) ||
          (secondaryButtonText && secondaryButtonUrl) ? (
            <div className={styles.actions}>
              {primaryButtonText && primaryButtonUrl ? (
                <ShopAction
                  href={primaryButtonUrl}
                  className="shop-btn shop-btn-primary"
                >
                  {primaryButtonText} <ArrowIcon />
                </ShopAction>
              ) : null}
              {secondaryButtonText && secondaryButtonUrl ? (
                <ShopAction href={secondaryButtonUrl} className="shop-btn">
                  <BoltIcon /> {secondaryButtonText}
                </ShopAction>
              ) : null}
            </div>
          ) : null}
        </div>
        {data?.category && (
          <CmssyLink href={`/c/${data.category.slug}`} className={styles.spot}>
            <span>
              <PlusIcon />
            </span>
            {data.category.name}
          </CmssyLink>
        )}
      </div>

      {valueProps.length > 0 ? (
        <ul className={styles.props}>
          {valueProps.map((prop, index) => (
            <li key={index}>
              {
                [
                  <TruckIcon key="truck" />,
                  <LayersIcon key="layers" />,
                  <QuickOrderIcon key="order" />,
                  <BoltIcon key="bolt" />,
                ][index]
              }
              <div>
                <strong>{prop.title}</strong>
                {prop.text ? <span>{prop.text}</span> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
