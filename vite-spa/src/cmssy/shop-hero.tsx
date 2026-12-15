import { useState } from "react";
import { Action } from "./action";
import { catalogLink } from "../lib/links";
import { Icon } from "../icons";
import type { Product } from "../services/catalog";
import { fields, type BlockProps } from "@cmssy/react";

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
  context,
}: BlockProps<typeof shopHeroProps, { items: Product[] }>) {
  const pl = context?.locale.current === "pl";
  const [index, setIndex] = useState(0);
  const items = data?.items ?? [];
  const item = items[index] ?? items[0];
  const props = content.props ?? [];
  return (
    <section className="hero">
      <div className="wrap">
        <div className="stage">
          <div className="intro">
            <h1>{content.heading}</h1>
            {content.text && <p>{content.text}</p>}
            <div className="actions">
              <Action
                href={content.primaryButtonUrl}
                label={content.primaryButtonText}
                locale={context?.locale}
                primary
              />
              <Action
                href={content.secondaryButtonUrl}
                label={content.secondaryButtonText}
                locale={context?.locale}
              />
            </div>
          </div>
          {item && (
            <div className="showcase">
              <a className="drawing" href={catalogLink(undefined, item.slug)}>
                <span className="index">
                  {String(index + 1).padStart(2, "0")} /{" "}
                  {String(items.length).padStart(2, "0")}
                </span>
                <img
                  key={item.id}
                  src={item.image ?? undefined}
                  alt={item.title}
                  fetchPriority="high"
                />
                <span className="cross" aria-hidden="true" />
              </a>
              <div className="caption">
                <a aria-live="polite" href={catalogLink(undefined, item.slug)}>
                  <small>
                    {[item.brand, item.sku].filter(Boolean).join(" / ")}
                  </small>
                  <strong>{item.title}</strong>
                </a>
                {items.length > 1 && (
                  <div className="controls">
                    <button
                      className="round"
                      aria-label={pl ? "Poprzednia część" : "Previous part"}
                      onClick={() =>
                        setIndex((index + items.length - 1) % items.length)
                      }
                    >
                      <Icon name="back" />
                    </button>
                    <button
                      className="round"
                      aria-label={pl ? "Następna część" : "Next part"}
                      onClick={() => setIndex((index + 1) % items.length)}
                    >
                      <Icon name="arrow" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        {props.length > 0 && (
          <ul className="benefits">
            {props.map((p, i) => (
              <li key={i}>
                <Icon
                  name={
                    i === 0
                      ? "truck"
                      : i === 1
                        ? "box"
                        : i === 2
                          ? "code"
                          : "bolt"
                  }
                />
                <div>
                  <strong>{p.title}</strong>
                  <span>{p.text}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
