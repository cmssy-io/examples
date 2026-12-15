"use client";

import { useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useLocalePath,
  useShopCopy,
  useShopPathname,
} from "@/components/shop/locale-ui";
import { SearchIcon } from "@/components/shop/ui/icons";
import { updateListing } from "@/lib/listing";
import styles from "./SiteHeader.module.css";

export function HeaderSearch({
  placeholder,
  onFocus,
}: {
  placeholder?: string;
  onFocus: () => void;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const localePath = useLocalePath();
  const pathname = useShopPathname();
  const copy = useShopCopy();
  const input = useRef<HTMLInputElement>(null);
  const canSearchInPlace = () =>
    pathname === "/c/all" && document.getElementById("listing-start") !== null;
  const term = params.get("q") ?? "";

  useEffect(() => {
    if (input.current) input.current.value = term;
  }, [term, pathname]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  return (
    <form
      className={styles.search}
      role="search"
      action={localePath("/c/all")}
      onSubmit={(event) => {
        event.preventDefault();
        const q = input.current?.value.trim() ?? "";
        if (canSearchInPlace()) {
          updateListing({ q }, true);
          input.current?.blur();
        } else {
          router.push(
            localePath(q ? `/c/all?q=${encodeURIComponent(q)}` : "/c/all"),
          );
        }
      }}
    >
      <button
        className={styles.searchButton}
        type="submit"
        aria-label={copy.search}
      >
        <SearchIcon />
      </button>
      <input
        ref={input}
        className={styles.searchInput}
        type="search"
        name="q"
        placeholder={placeholder || copy.searchPlaceholder}
        title={placeholder}
        defaultValue={term}
        aria-label={copy.searchAria}
        onFocus={onFocus}
        onChange={(event) => {
          if (canSearchInPlace())
            updateListing({ q: event.target.value }, true);
        }}
      />
      {placeholder && placeholder.length > 32 && (
        <span className={styles.shortHint} aria-hidden>
          {copy.searchPlaceholder}
        </span>
      )}
      <kbd aria-hidden>⌘ K</kbd>
    </form>
  );
}
