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
  if (!href || !label || !supported(href)) return null;
  const sku = href === "/quick-order";
  return (
    <a className={primary ? "action main" : "action"} href={link(href, locale)}>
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
