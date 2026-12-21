import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { loadCatalog } from "./services/catalog";
import { catalogNavigation } from "./lib/catalog-navigation";
import {
  CATALOG_PAGE_SIZE,
  MAX_CATALOG_PAGE,
  catalogCorrection,
  catalogLink,
  catalogPage,
} from "./lib/links";
import type { Category, Locales, Product } from "./services/catalog";

export function ProductTile({
  item,
  category,
  query,
  page,
  onNavigate,
}: {
  item: Product;
  category?: string;
  query?: string;
  page?: number;
  onNavigate?: () => void;
}) {
  return (
    <a
      className="tile"
      href={catalogLink(category, item.slug, query, page)}
      onClick={onNavigate}
    >
      <div className="photo">
        {item.image && <img loading="lazy" src={item.image} alt="" />}
      </div>
      <div className="serial">
        {item.brand}
        <span>{item.sku}</span>
      </div>
      <strong>{item.title}</strong>
    </a>
  );
}

function categoryTree(categories: Category[], slug: string) {
  const root = categories.find((c) => c.slug === slug);
  if (!root) return slug ? new Set<string>() : null;
  const ids = new Set([root.id]);
  for (const id of ids) {
    for (const category of categories)
      if (category.parentId === id) ids.add(category.id);
  }
  return ids;
}

function useCatalog(
  locales: Locales,
  params: URLSearchParams,
  correct: (hash: string) => void,
) {
  const [categories, setCategories] = useState<Category[]>([]);
  const page = catalogPage(params);
  const search = params.get("q")?.slice(0, 256) ?? "";
  const focusSearch = params.has("search");
  const [attempt, setAttempt] = useState(0);
  const category = params.get("category") ?? "";
  const slug = params.get("product");
  const { current, default: fallback } = locales;
  const key = JSON.stringify([
    current,
    fallback,
    attempt,
    category,
    page,
    search,
    slug,
  ]);
  const [result, setResult] = useState<{
    key: string;
    data?: Awaited<ReturnType<typeof loadCatalog>>;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(
      async () => {
        try {
          const { loadCategories, loadCatalog } =
            await import("./services/catalog");
          const site = { current, default: fallback };
          const groups = await loadCategories(site);
          if (signal.aborted) return;
          setCategories(groups);
          const ids = categoryTree(groups, category);
          const products = await loadCatalog(
            site,
            slug
              ? { slug, signal }
              : {
                  search,
                  categoryIds: ids ? [...ids] : undefined,
                  limit: CATALOG_PAGE_SIZE,
                  offset: (page - 1) * CATALOG_PAGE_SIZE,
                  signal,
                },
          );
          if (signal.aborted) return;
          if (!slug && !products.chooseCategory) {
            const next = catalogCorrection(
              page,
              products.total,
              category,
              search,
            );
            if (next) return correct(next);
          }
          setResult({ key, data: products });
        } catch {
          if (!signal.aborted) setResult({ key });
        }
      },
      search && !slug ? 200 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [current, fallback, key, category, page, search, slug, correct]);

  return {
    categories,
    category,
    page,
    search,
    slug,
    focusSearch,
    catalog: result?.key === key ? result.data : undefined,
    failed: result?.key === key && !result.data,
    retry: () => setAttempt((n) => n + 1),
  };
}

function CatalogPanel({
  locales,
  params,
  navigation,
}: {
  locales: Locales;
  params: URLSearchParams;
  navigation: ReturnType<typeof catalogNavigation>;
}) {
  const { close } = navigation;
  const pl = locales.current === "pl";
  const {
    categories,
    catalog,
    failed,
    retry,
    category,
    page,
    search,
    slug,
    focusSearch,
  } = useCatalog(locales, params, navigation.correct);
  const items = catalog?.items;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    if (slug) dialog.current?.querySelector("button")?.focus();
    else if (focusSearch) input.current?.focus();
  }, [category, slug, focusSearch, page]);
  const product = slug ? items?.[0] : undefined;
  const partial = !!search.trim() && catalog?.brandsAvailable === false;
  const retryButton = (
    <button className="action" type="button" onClick={retry}>
      {pl ? "Spróbuj ponownie" : "Retry"}
    </button>
  );
  const title = pl ? "Katalog części" : "Parts catalog";
  const placeholder = pl ? "Nazwa, marka lub SKU" : "Name, brand or SKU";
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="panel">
        <div className="dialogHead">
          {slug ? (
            <a
              className="action"
              href={catalogLink(category, undefined, search, page)}
            >
              <Icon name="back" />
              {title}
            </a>
          ) : (
            <h2>{title}</h2>
          )}
          <button
            className="round"
            type="button"
            onClick={close}
            aria-label={pl ? "Zamknij" : "Close"}
          >
            <Icon name="close" />
          </button>
        </div>
        {!slug && (
          <div className="filters">
            <label>
              <Icon name="search" />
              <input
                ref={input}
                type="search"
                value={search}
                onChange={(e) =>
                  navigation.search(
                    catalogLink(category, undefined, e.target.value),
                  )
                }
                aria-label={placeholder}
                placeholder={placeholder}
                maxLength={256}
              />
            </label>
            {categories.length > 0 && (
              <select
                value={category}
                aria-label={pl ? "Kategoria" : "Category"}
                onChange={(e) => {
                  navigation.flush();
                  location.hash = catalogLink(
                    e.target.value,
                    undefined,
                    search,
                  );
                }}
              >
                <option value="">
                  {pl ? "Wszystkie kategorie" : "All categories"}
                </option>
                {category && !categories.some((c) => c.slug === category) && (
                  <option value={category} disabled>
                    {pl ? "Kategoria niedostępna" : "Unavailable category"}
                  </option>
                )}
                {categories.map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
        {partial && !slug && (
          <div role="alert">
            <p>
              {pl
                ? "Dane marek są chwilowo niedostępne. Wyszukiwanie obejmuje tylko nazwy produktów i SKU."
                : "Brand information is temporarily unavailable. Search is limited to product names and SKUs."}
            </p>
            {retryButton}
          </div>
        )}
        {failed ? (
          retryButton
        ) : !items ? (
          <p role="status">{pl ? "Wczytywanie…" : "Loading…"}</p>
        ) : catalog?.chooseCategory ? (
          <p role="status">
            {pl ? "Wybierz podkategorię." : "Choose a subcategory."}
          </p>
        ) : product ? (
          <article className="detail">
            <div className="photo">
              {product.image && <img src={product.image} alt={product.title} />}
            </div>
            <div>
              <div className="serial">
                {product.brand}
                <span>{product.sku}</span>
              </div>
              <h2>{product.title}</h2>
              <p>{product.description}</p>
              {product.categoryId &&
                categories
                  .filter((c) => c.id === product.categoryId)
                  .map((c) => (
                    <a key={c.id} className="action" href={catalogLink(c.slug)}>
                      {c.name}
                      <Icon name="arrow" />
                    </a>
                  ))}
            </div>
          </article>
        ) : !slug && items.length ? (
          <>
            <p role="status">
              {pl ? "Wyniki" : "Results"} ({catalog?.total})
            </p>
            <div className="products">
              {items.map((item) => (
                <ProductTile
                  key={item.id}
                  item={item}
                  category={category}
                  query={search}
                  page={page}
                  onNavigate={navigation.flush}
                />
              ))}
            </div>
          </>
        ) : !slug && partial ? (
          <p role="status">
            {pl
              ? "Brak dopasowań po nazwie lub SKU. Wyniki dla marek są niedostępne."
              : "No matches by name or SKU. Brand results are unavailable."}
          </p>
        ) : (
          <p role="status">
            {pl ? "Nie znaleziono części." : "No parts found."}
          </p>
        )}
        {!slug && catalog && (page > 1 || catalog.hasMore) && (
          <nav aria-label={pl ? "Strony katalogu" : "Catalog pages"}>
            {page > 1 && (
              <a
                className="action"
                href={catalogLink(category, undefined, search, page - 1)}
                onClick={navigation.flush}
              >
                {pl ? "Poprzednia" : "Previous"}
              </a>
            )}
            {catalog.hasMore &&
              (page < MAX_CATALOG_PAGE ? (
                <a
                  className="action"
                  href={catalogLink(category, undefined, search, page + 1)}
                  onClick={navigation.flush}
                >
                  {pl ? "Następna" : "Next"}
                </a>
              ) : (
                <p>{pl ? "Zawęź wyszukiwanie." : "Narrow your search."}</p>
              ))}
          </nav>
        )}
      </div>
    </dialog>
  );
}

// Hash navigation leaves the current CMS route and editor query intact.
export function Catalog({ locales }: { locales: Locales }) {
  const [hash, setHash] = useState(location.hash);
  const [navigation] = useState(() => catalogNavigation(window, setHash));
  useEffect(() => {
    window.addEventListener("hashchange", navigation.sync);
    window.addEventListener("popstate", navigation.sync);
    return () => {
      navigation.cancel();
      window.removeEventListener("hashchange", navigation.sync);
      window.removeEventListener("popstate", navigation.sync);
    };
  }, [navigation]);
  if (!/^#catalog(?:\?|$)/.test(hash)) return null;
  return (
    <CatalogPanel
      locales={locales}
      params={new URLSearchParams(hash.split("?")[1])}
      navigation={navigation}
    />
  );
}
