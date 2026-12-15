import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import { catalogLink } from "./lib/links";
import type { Category, Locales, Product } from "./services/catalog";

export function ProductTile({
  item,
  category,
  query,
}: {
  item: Product;
  category?: string;
  query?: string;
}) {
  return (
    <a className="tile" href={catalogLink(category, item.slug, query)}>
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

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ł/g, "l")
    .replace(/[-_\s/]+/g, " ");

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
  replaceHash,
  close,
}: {
  locales: Locales;
  params: URLSearchParams;
  replaceHash: (hash: string) => void;
  close: () => void;
}) {
  const pl = locales.current === "pl";
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<Product[]>();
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

      .then(async ({ loadCategories, loadProducts }) => {
        const site = { current, default: fallback };
        const [products, groups] = await Promise.all([
          loadProducts(site, { limit: Infinity }),
          loadCategories(site),
        ]);
        if (active) {
          setCategories(groups);
          setItems(products);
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
  const terms = normalize(search.trim()).split(" ").filter(Boolean);
  const matches = items?.filter((item) => {
    if (ids && (!item.categoryId || !ids.has(item.categoryId))) return false;
    const name = normalize([item.title, item.brand, item.sku].join(" "));
    return terms.every((t) => name.includes(t));
  });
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
                  replaceHash(catalogLink(category, undefined, e.target.value))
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
        {failed ? (
          <button
            className="action"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {pl ? "Spróbuj ponownie" : "Retry"}
          </button>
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
        ) : !slug && matches?.length ? (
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
                />
              ))}
            </div>
          </>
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
  useEffect(() => {
    const sync = () => setHash(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  if (!/^#catalog(?:\?|$)/.test(hash)) return null;
  function replaceHash(next: string) {
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search + next,
    );
    setHash(next);
  }
  return (
    <CatalogPanel
      locales={locales}
      params={new URLSearchParams(hash.split("?")[1])}
      replaceHash={replaceHash}
      close={() => replaceHash("")}
    />
  );
}
