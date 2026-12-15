import { localePath } from "../../lib/locale-path";
import styles from "./language-switcher.module.css";
import { useShopLocation, useShopSearch, useShopPathname } from "./locale-ui";

const LABELS: Record<string, string> = {
  en: "EN",
  no: "NO",
  pl: "PL",
};

export function LanguageSwitcher() {
  const { locale, defaultLocale, locales } = useShopLocation();
  const query = useShopSearch().toString();
  const search = query ? "?" + query : "";
  const pathname = useShopPathname();

  if (locales.length < 2) return null;

  return (
    <div className={styles.switcher}>
      {locales.map((option) => (
        <a
          key={option}
          href={`${localePath(pathname, option, defaultLocale)}${search}`}
          aria-current={option === locale ? "true" : undefined}
          className={option === locale ? styles.active : styles.option}
        >
          {LABELS[option] ?? option.toUpperCase()}
        </a>
      ))}
    </div>
  );
}
