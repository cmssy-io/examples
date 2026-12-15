import { useEffect } from "react";
import { Catalog } from "../catalog";
import { Icon, Mark } from "../icons";
import { catalogLink } from "../lib/links";
import { fields, type BlockProps } from "@cmssy/react";
import type { Category } from "../services/catalog";
import { CATEGORY_MODEL } from "../services/catalog-models";

// Field for field the same declaration as next-storefront's, and that is not a
// stylistic preference: the block manifest is per-workspace, all four examples
// point at cmssy/cmssy-demo, and whichever handshake ran last decides what the
// editor offers everyone. A narrower schema here would quietly take fields away
// from the Next example's editor.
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
  categories: Category[];
}

export function SiteHeader({
  content,
  data,
  context,
}: BlockProps<typeof siteHeaderProps, SiteHeaderData>) {
  const all = data?.categories ?? [];
  const picked = (content.navCategories ?? [])
    .map((item) => item.category?.id)
    .filter((id): id is string => Boolean(id));
  // Empty means every category, which is what the field's own helper text
  // promises the editor.
  const categories = picked.length
    ? picked
        .map((id) => all.find((category) => category.id === id))
        .filter((category): category is Category => Boolean(category))
    : all;

  const locales = context?.locale ?? { current: "en", default: "en" };
  const pl = locales.current === "pl";
  useEffect(() => {
    document.documentElement.lang = locales.current;
    document.title = [
      content.brandName,
      document.querySelector("main h1,main h2")?.textContent,
    ]
      .filter(Boolean)
      .join(" | ");
  }, [locales.current, content.brandName]);
  const otherPath = location.pathname.replace(/^\/pl(?=\/|$)/, "") || "/";
  return (
    <>
      <header>
        <div className="mast wrap">
          <a className="logo" href={pl ? "/pl" : "/"}>
            <Mark />
            {content.brandName}
          </a>
          <details
            className="menu"
            onKeyDown={(e) => {
              if (e.key === "Escape") e.currentTarget.open = false;
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget))
                e.currentTarget.open = false;
            }}
          >
            <summary>
              <Icon name="grid" />
              {pl ? "Katalog" : "Catalog"}
            </summary>
            <nav
              onClick={(e) =>
                e.currentTarget.closest("details")?.removeAttribute("open")
              }
            >
              <a href="#catalog">{pl ? "Wszystkie części" : "All parts"}</a>
              {categories.map((c) => (
                <a key={c.id} href={catalogLink(c.slug)}>
                  {c.name}
                </a>
              ))}
            </nav>
          </details>
          <a
            className="search"
            href="#catalog?search"
            aria-label={content.searchPlaceholder || (pl ? "Szukaj" : "Search")}
          >
            <Icon name="search" />
            <span>{content.searchPlaceholder}</span>
          </a>
          {content.dispatchNote && (
            <span className="dispatch">{content.dispatchNote}</span>
          )}
          <a
            className="language"
            href={pl ? otherPath : "/pl" + (otherPath === "/" ? "" : otherPath)}
            hrefLang={pl ? "en" : "pl"}
          >
            {pl ? "EN" : "PL"}
          </a>
        </div>
      </header>
      <Catalog categories={all} locales={locales} />
    </>
  );
}
