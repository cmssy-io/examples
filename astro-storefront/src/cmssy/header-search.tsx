import {
  useLocalePath,
  useShopCopy,
  useShopSearch,
} from "../components/shop/locale-ui";
import { MAX_SEARCH_LENGTH } from "../lib/listing";
import { SearchIcon } from "./icons";
import styles from "./site-header.module.css";

const CATALOG_PATH = "/c/all";

export function HeaderSearch({ placeholder }: { placeholder?: string }) {
  const localePath = useLocalePath();
  const copy = useShopCopy();
  const params = useShopSearch();

  return (
    <form
      className={styles.search}
      action={localePath(CATALOG_PATH)}
      method="get"
    >
      <input
        id="sku-search"
        key={params.get("q") ?? ""}
        className={styles.searchInput}
        type="search"
        maxLength={MAX_SEARCH_LENGTH}
        name="q"
        placeholder={placeholder ?? copy.searchPlaceholder}
        defaultValue={params.get("q") ?? ""}
        aria-label={copy.searchAria}
      />
      <button
        className={styles.searchButton}
        type="submit"
        aria-label={copy.search}
      >
        <SearchIcon />
      </button>
    </form>
  );
}
