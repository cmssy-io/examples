import type { ReactNode } from "react";
import { CmssyLink } from "../components/cmssy-link";
import { useShopCopy } from "../components/shop/locale-ui";

// The shared demo's account and quick-order pages belong to the full shop.
export function ShopAction({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  const copy = useShopCopy();
  if (/^\/account(?:[/?#]|$)/.test(href)) return null;
  if (href === "/quick-order")
    return (
      <a className={className} href="#sku-search">
        {copy.searchSku}
      </a>
    );
  return (
    <CmssyLink className={className} href={href}>
      {children}
    </CmssyLink>
  );
}
