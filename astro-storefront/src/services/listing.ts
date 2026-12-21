import { categoryWithDescendants, leafCategories } from "../lib/category-tree";
import {
  MAX_CATALOG_VALUES,
  lastCatalogPage,
  listingFilters,
  listingPage,
  listingProduct,
} from "../lib/listing";
import { retryMode } from "../lib/cmssy/retry-mode";
import {
  loadBrandIndex,
  loadCategories,
  PAGE_SIZE,
  PRODUCT_MODEL,
  toProduct,
} from "./catalog";
import { client } from "./gateway";
import { fetchProductRoles, fetchShopSettings } from "./site";

export async function loadListing(
  slug: string,
  locale: string,
  params: URLSearchParams,
) {
  const [categories, index, shop, roles] = await Promise.all([
    loadCategories(locale),
    loadBrandIndex(locale, []),
    fetchShopSettings(),
    fetchProductRoles(PRODUCT_MODEL),
  ]);
  const category =
    slug === "all" ? null : categories.find((item) => item.slug === slug);
  if (slug !== "all" && !category) return null;
  const scope = category
    ? categoryWithDescendants(categories, category.id)
    : undefined;
  const summary = {
    category: category
      ? { name: category.name, description: category.description }
      : null,
    categorySlug: slug,
  };
  if (category && scope && scope.length > MAX_CATALOG_VALUES) {
    return {
      ...summary,
      chooseCategory: true as const,
      categories: categories
        .filter(({ parentId }) => parentId === category.id)
        .map(({ name, slug }) => ({ name, slug })),
    };
  }
  // An oversized brand dictionary must not prevent a title or SKU search.
  const brands = index && index.size <= MAX_CATALOG_VALUES ? index : null;
  const filters = listingFilters(params, brands);
  const known = Array.from(brands?.values() ?? []);
  const bySlug = new Map(known.map(({ slug, id }) => [slug, id]));
  const options = {
    modelSlug: PRODUCT_MODEL,
    locale,
    limit: PAGE_SIZE,
    search: filters.q || undefined,
    sort: filters.sort,
    priceMin: filters.min ?? undefined,
    priceMax: filters.max ?? undefined,
    stockStates: filters.stocks,
    scope: scope
      ? {
          field: "category" as const,
          values: scope,
        }
      : undefined,
    facet: brands
      ? {
          field: "brand" as const,
          values: filters.brands.map(
            (slug) => bySlug.get(slug) ?? slug.slice(0, 128),
          ),
          labels: Object.fromEntries(
            known.map(({ id, name }) => [id, name.slice(0, 256)]),
          ),
        }
      : undefined,
    retry: retryMode(),
  } as const;
  const read = (page: number) =>
    client.commerce.products.catalog({
      ...options,
      offset: (page - 1) * PAGE_SIZE,
    });
  const requested = listingPage(params.get("page"), PAGE_SIZE);
  const initial = await read(requested);
  const pageCount = Math.max(1, Math.ceil(initial.total / PAGE_SIZE));
  const pages = Math.min(pageCount, lastCatalogPage(PAGE_SIZE));
  const page = Math.min(requested, pages);
  const result = page < requested && initial.total ? await read(page) : initial;
  const { facets, total, nextChangeAt, serverTime } = result;

  return {
    ...summary,
    chooseCategory: false as const,
    limited: pages < pageCount,
    page,
    pages,
    total,
    nextChangeAt,
    serverTime,
    brandsAvailable: brands !== null,
    brandOptions: known.map(({ name, slug }) => ({ name, slug })),
    filters,
    facets: {
      ...facets,
      values: Object.fromEntries(
        known.flatMap(({ id, slug }) =>
          facets.values[id] ? [[slug, facets.values[id]]] : [],
        ),
      ),
    },
    categories: leafCategories(categories).map(({ name, slug, image }) => ({
      name,
      slug,
      image,
    })),
    products: result.items.map(({ record }) =>
      listingProduct(toProduct(record, shop, roles, index)),
    ),
  };
}

export type CatalogResult = NonNullable<
  Awaited<ReturnType<typeof loadListing>>
>;
export type CatalogData = Extract<CatalogResult, { chooseCategory: false }>;
