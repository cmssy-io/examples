"use client";

import { useSearchParams } from "next/navigation";
import { localePath } from "@/lib/locale-path";
import { useShopCopy, useShopLocale, useShopPathname } from "./locale-ui";
import { ChevronIcon } from "./ui/icons";
import styles from "./language-switcher.module.css";

export function LanguageSwitcher() {
  const { locale, defaultLocale, locales } = useShopLocale();
  const pathname = useShopPathname();
  const query = useSearchParams().toString();
  const copy = useShopCopy();
  if (locales.length < 2) return null;

  return (
    <label className={styles.switcher}>
      {locale.toUpperCase()} <ChevronIcon />
      <select
        aria-label={copy.language}
        value={locale}
        onChange={(event) => {
          const path = localePath(pathname, event.target.value, defaultLocale);
          window.location.assign(query ? `${path}?${query}` : path);
        }}
      >
        {locales.map((option) => (
          <option value={option} key={option}>
            {option.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
