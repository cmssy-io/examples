import { Icon } from "../icons";
import { link, supported } from "../lib/links";

export function Action({
  href,
  label,
  pl,
  primary = false,
}: {
  href?: string | null;
  label?: string | null;
  pl: boolean;
  primary?: boolean;
}) {
  if (!href || !label || !supported(href)) return null;
  const sku = href === "/quick-order";
  return (
    <a className={primary ? "action main" : "action"} href={link(href, pl)}>
      {sku && <Icon name="code" />}
      {sku ? (pl ? "Szukaj po SKU" : "Search by SKU") : label}
      {primary && <Icon name="arrow" />}
    </a>
  );
}
