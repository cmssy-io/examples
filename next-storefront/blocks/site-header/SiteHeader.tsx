"use client";

import Link from "next/link";
import { useState, useRef } from "react";
import { fields, type BlockProps } from "@cmssy/react";
import { CATEGORY_MODEL } from "@/lib/catalog-models";
import { useCart } from "@/components/shop/cart-provider";
import { useCmssyUser } from "@/components/shop/user-provider";
import { useCartUi } from "@/components/shop/cart-ui";
import { LanguageSwitcher } from "@/components/shop/language-switcher";
import { useLocalePath, useShopCopy } from "@/components/shop/locale-ui";
import { HeaderSearch } from "./HeaderSearch";
import type { MegaCategory } from "./load-mega";
import {
  AccountIcon,
  BrandMark,
  CartIcon,
  ChevronIcon,
  MenuIcon,
} from "@/components/shop/ui/icons";
import { MegaMenu } from "./MegaMenu";
import styles from "./SiteHeader.module.css";

export const siteHeaderProps = {
  utilityNote: fields.text({ label: "Utility bar note" }),
  hoursNote: fields.text({ label: "Opening hours" }),
  signInLabel: fields.text({
    label: "Sign-in label",
    defaultValue: "Trade sign in",
  }),
  brandName: fields.text({ label: "Brand name", required: true }),
  brandKicker: fields.text({ label: "Brand kicker" }),
  searchPlaceholder: fields.text({ label: "Search placeholder" }),
  dispatchNote: fields.text({ label: "Dispatch note" }),
  navCategories: fields.relation({
    label: "Navigation categories",
    model: CATEGORY_MODEL,
    multiple: true,
    localized: false,
    helperText:
      "Choose categories for the Catalog menu. Leave empty to show all end categories with products.",
  }),
};

export interface SiteHeaderData {
  categories: MegaCategory[];
}

// Older headers stored a repeater of { category } rows.
function categoryId(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return;
  if ("category" in value) return categoryId(value.category);
  if ("id" in value && typeof value.id === "string") return value.id;
}

function selectCategories(
  all: MegaCategory[],
  selection: readonly unknown[],
): MegaCategory[] {
  const ids = selection.map(categoryId).filter((id): id is string => Boolean(id));
  if (ids.length === 0) return all.filter((category) => category.isLeaf);
  return [...new Set(ids)].flatMap((id) => {
    const category = all.find((candidate) => candidate.id === id);
    return category ? [category] : [];
  });
}

export default function SiteHeader({
  content,
  data,
}: BlockProps<typeof siteHeaderProps, SiteHeaderData>) {
  const { itemCount } = useCart();
  const { openDrawer } = useCartUi();
  const { user } = useCmssyUser();
  const localePath = useLocalePath();
  const copy = useShopCopy();

  const [megaOpen, setMegaOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const categories = selectCategories(
    data?.categories ?? [],
    content.navCategories ?? [],
  );
  const brandName = content.brandName ?? "";
  const signInLabel = content.signInLabel ?? copy.tradeSignIn;
  const closeMega = () => setMegaOpen(false);

  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <header
      className={styles.header}
      onKeyDown={(event) => {
        if (event.key === "Escape" && megaOpen) {
          closeMega();
          trigger.current?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeMega();
      }}
    >
      <div className={styles.headerInner}>
        <Link
          href={localePath("/")}
          className={styles.brand}
          title={content.brandKicker}
          onClick={closeMega}
        >
          <BrandMark />
          {brandName}
        </Link>
        <nav className={styles.nav} aria-label={copy.categoriesAria}>
          <button
            className={styles.navTrigger}
            type="button"
            ref={trigger}
            aria-expanded={megaOpen}
            aria-label={copy.catalog}
            onClick={() => setMegaOpen(!megaOpen)}
          >
            <MenuIcon />
            <span>{copy.catalog}</span>
            <ChevronIcon />
          </button>
          <Link
            className={styles.quick}
            href={localePath("/quick-order")}
            onClick={closeMega}
          >
            {copy.quickOrder}
          </Link>
          {megaOpen && (
            <>
              <div className={styles.scrim} onClick={closeMega} aria-hidden />
              <div className={styles.menu}>
                <div className={styles.menuLinks}>
                  <Link href={localePath("/c/all")} onClick={closeMega}>
                    {copy.allProducts}
                  </Link>
                  <Link href={localePath("/quick-order")} onClick={closeMega}>
                    {copy.quickOrder}
                  </Link>
                </div>
                <MegaMenu
                  categories={categories}
                  activeIndex={activeIndex}
                  onActivate={setActiveIndex}
                  onClose={closeMega}
                />
                <div className={styles.utility}>
                  <span>{content.utilityNote}</span>
                  <span>{content.hoursNote}</span>
                  <span>{content.dispatchNote}</span>
                </div>
              </div>
            </>
          )}
        </nav>

        <HeaderSearch
          placeholder={content.searchPlaceholder}
          onFocus={closeMega}
        />

        <div className={styles.actions}>
          <LanguageSwitcher />
          <Link
            href={localePath("/account")}
            className={styles.action}
            title={user ? user.email : signInLabel}
            aria-label={copy.account}
            onClick={closeMega}
          >
            <AccountIcon />
            <span>{copy.account}</span>
          </Link>
          <Link
            href={localePath("/cart")}
            className={styles.action}
            aria-label={`${copy.cart} (${itemCount})`}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              )
                return;
              event.preventDefault();
              closeMega();
              openDrawer();
            }}
          >
            <CartIcon />
            <span>{copy.cart}</span>
            <b className={styles.badge}>{itemCount}</b>
          </Link>
        </div>
      </div>
    </header>
  );
}
