import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { searchCatalog } from "./lib/catalog-search";
import { catalogNavigation } from "./lib/catalog-navigation";
import { catalogLink } from "./lib/links";
import type { Category, Locales, Product } from "./services/catalog";

export function ProductTile({
  item,
  category,
  query,
  onNavigate,
}: {
  item: Product;
  category?: string;
  query?: string;
  onNavigate?: () => void;
}) {
  return (
    <a
      className="tile"
      href={catalogLink(category, item.slug, query)}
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
  const [categories, setCategories] = useState<Category[]>([]);
  const [catalog, setCatalog] = useState<{
    items: Product[];
    brandsAvailable: boolean;
  }>();
  const items = catalog?.items;
  const [failed, setFailed] = useState(false);
  const search = params.get("q") ?? "";
  const focusSearch = params.has("search");
  const [attempt, setAttempt] = useState(0);
  const category = params.get("category") ?? "";
  const slug = params.get("product");
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { current, default: fallback } = locales;
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    if (slug) dialog.current?.querySelector("button")?.focus();
    else if (focusSearch) input.current?.focus();
  }, [category, slug, focusSearch]);
  useEffect(() => {
    let active = true;
    import("./services/catalog")
      .then(async ({ loadCategories, loadCatalog }) => {
        const site = { current, default: fallback };
        const [products, groups] = await Promise.all([
          loadCatalog(site),
          loadCategories(site),
        ]);
        if (active) {
          setCategories(groups);
          setCatalog(products);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [current, fallback, attempt]);

  const product = items?.find((i) => i.slug === slug);
  const ids = categoryTree(categories, category);
  const { matches, partial } = searchCatalog(
    items ?? [],
    ids,
    search,
    catalog?.brandsAvailable ?? true,
  );
  const retry = () => {
    setFailed(false);
    setCatalog(undefined);
    setAttempt((n) => n + 1);
  };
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
              href={catalogLink(category, undefined, search)}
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
              />
            </label>
            {items && (
              <select
                value={category}
                aria-label={pl ? "Kategoria" : "Category"}
                onChange={(e) => {
                  navigation.flush();
                  location.hash = catalogLink(e.target.value);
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
        ) : !slug && matches.length ? (
          <>
            <p role="status">
              {pl ? "Wyniki" : "Results"} ({matches.length})
            </p>
            <div className="products">
              {matches.map((item) => (
                <ProductTile
                  key={item.id}
                  item={item}
                  category={category}
                  query={search}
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
