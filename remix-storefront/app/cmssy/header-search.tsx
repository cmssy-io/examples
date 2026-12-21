import { useNavigate, useSearchParams } from "react-router";
import { useLocalePath, useShopCopy } from "../components/shop/locale-ui";
import { MAX_SEARCH_LENGTH } from "../lib/listing";
import { SearchIcon } from "./icons";
import styles from "./site-header.module.css";

const CATALOG_PATH = "/c/all";

export function HeaderSearch({ placeholder }: { placeholder?: string }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const localePath = useLocalePath();
  const copy = useShopCopy();

  return (
    <form
      className={styles.search}
      action={localePath(CATALOG_PATH)}
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const search = String(form.get("q") ?? "").trim();
        void navigate(
          localePath(
            search
              ? `${CATALOG_PATH}?q=${encodeURIComponent(search)}`
              : CATALOG_PATH,
          ),
        );
      }}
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
