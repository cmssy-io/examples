import { fields, type BlockProps } from "@cmssy/react";
import { useState, useEffect, useRef } from "react";
import { Link } from "react-router";
import { useCart } from "../components/shop/cart-provider";
import { useCartUi } from "../components/shop/cart-ui";
import { LanguageSwitcher } from "../components/shop/language-switcher";
import { useLocalePath, useShopCopy } from "../components/shop/locale-ui";
import { CATEGORY_MODEL } from "../services/catalog-models";
import { HeaderNav } from "./header-nav";
import { HeaderSearch } from "./header-search";
import { CartIcon, BrandMark } from "../components/shop/ui/icons";
import type { MegaCategory } from "./load-mega";
import styles from "./site-header.module.css";

export const siteHeaderProps = {
  utilityNote: fields.text({ label: "Utility bar note" }),
  hoursNote: fields.text({ label: "Opening hours" }),
  brandName: fields.text({ label: "Brand name", required: true }),
  brandKicker: fields.text({ label: "Brand kicker" }),
  searchPlaceholder: fields.text({ label: "Search placeholder" }),
  dispatchNote: fields.text({ label: "Dispatch note" }),
  navCategories: fields.repeater({
    label: "Navigation categories",
    itemLabel: "Category",
    addButtonLabel: "Add category",
    helperText: "Leave empty to show every category.",
    itemSchema: {
      category: fields.relation({
        label: "Category",
        model: CATEGORY_MODEL,
        required: true,
        localized: false,
      }),
    },
  }),
};

export interface SiteHeaderData {
  categories: MegaCategory[];
}

type NavSelection = NonNullable<
  BlockProps<typeof siteHeaderProps>["content"]["navCategories"]
>;

function selectCategories(
  all: MegaCategory[],
  selection: NavSelection,
): MegaCategory[] {
  const ids = selection
    .map((item) => item.category?.id)
    .filter((id): id is string => Boolean(id));
  if (ids.length === 0) return all;
  return ids.flatMap((id) => {
    const category = all.find((candidate) => candidate.id === id);
    return category ? [category] : [];
  });
}

export function SiteHeader({
  content,
  data,
}: BlockProps<typeof siteHeaderProps, SiteHeaderData>) {
  const { cart } = useCart();
  const { openDrawer } = useCartUi();
  const localePath = useLocalePath();
  const copy = useShopCopy();

  const [megaOpen, setMegaOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const categories = selectCategories(
    data?.categories ?? [],
    content.navCategories ?? [],
  );
  const itemCount = cart?.itemCount ?? 0;
  const brandName = content.brandName ?? "";
  const closeMega = () => setMegaOpen(false);

  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!megaOpen) return;
    const closeOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setMegaOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, [megaOpen]);

  return (
    <header
      className={styles.header}
      ref={root}
      onKeyDown={(event) => {
        if (event.key === "Escape" && megaOpen) {
          closeMega();
          root.current
            ?.querySelector<HTMLButtonElement>("[aria-expanded]")
            ?.focus();
        }
      }}
    >
      <div className={styles.headerInner}>
        <Link
          to={localePath("/")}
          className={styles.brand}
          title={content.brandKicker}
          onClick={closeMega}
        >
          <BrandMark />
          {brandName}
        </Link>
        <HeaderNav
          categories={categories}
          megaOpen={megaOpen}
          activeIndex={activeIndex}
          onOpenChange={setMegaOpen}
          onActivate={setActiveIndex}
          onClose={closeMega}
          notes={[
            content.utilityNote,
            content.hoursNote,
            content.dispatchNote,
          ].filter((note): note is string => Boolean(note))}
        />
        <HeaderSearch placeholder={content.searchPlaceholder} />

        <div className={styles.actions}>
          <LanguageSwitcher />
          <Link
            to={localePath("/cart")}
            className={styles.action}
            aria-label={
              itemCount ? copy.cart + " (" + itemCount + ")" : copy.cart
            }
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
              ) {
                return;
              }
              event.preventDefault();
              closeMega();
              openDrawer();
            }}
          >
            <CartIcon />
            <span>{copy.cart}</span>
            {itemCount > 0 ? (
              <span className={styles.badge}>{itemCount}</span>
            ) : null}
          </Link>
        </div>
      </div>
    </header>
  );
}
