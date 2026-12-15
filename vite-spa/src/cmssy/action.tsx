import { Icon } from "../icons";
import { link, supported, type Locale } from "../lib/links";

export function Action({
  href,
  label,
  locale,
  primary = false,
}: {
  href?: string | null;
  label?: string | null;
  locale?: Locale;
  primary?: boolean;
}) {
  if (!href || !label || !supported(href, locale)) return null;
  const target = link(href, locale);
  const sku = target === "#catalog?search";
  return (
    <a className={primary ? "action main" : "action"} href={target}>
      {sku && <Icon name="code" />}
      {sku
        ? locale?.current === "pl"
          ? "Szukaj po SKU"
          : "Search by SKU"
        : label}
      {primary && <Icon name="arrow" />}
    </a>
  );
}
