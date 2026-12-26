import type { CmssyCatalogOptions } from "@cmssy/core";
import type { Models } from "../graphql/models";
import { categoryWithDescendants, leafCategories } from "../lib/category-tree";
import {
  MAX_CATALOG_VALUES,
  lastCatalogPage,
  listingFilters,
  listingPage,
  listingProduct,
} from "../lib/listing";
import { retryMode } from "../lib/cmssy/retry-mode";
import { minorUnitFactor } from "../lib/money";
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
  const filters = listingFilters(params, index, minorUnitFactor(shop.currency));
  const large = !!index && index.size > MAX_CATALOG_VALUES;
  const multipleBrands = large && filters.brands.length > 1;
  const useCategoryFacet = multipleBrands && !!scope && scope.length > 1;
  if (
    category &&
    scope &&
    (scope.length > MAX_CATALOG_VALUES ||
      (useCategoryFacet && categories.length > MAX_CATALOG_VALUES))
  ) {
    // When both dimensions exceed the facet limit, narrow the branch first.
    return {
      ...summary,
      chooseCategory: true as const,
      preserveBrands: filters.brands.length > 0,
      categories: categories
        .filter(({ parentId }) => parentId === category.id)
        .map(({ name, slug }) => ({ name, slug })),
    };
  }
  const availableBrands = (values: typeof index) =>
    Array.from(values?.values() ?? []).filter(
      ({ slug }) => !large || filters.brands.includes(slug),
    );
  const known = availableBrands(index);
  const bySlug = new Map(known.map(({ slug, id }) => [slug, id]));
  const selected = filters.brands.map(
    (slug) => bySlug.get(slug) ?? slug.slice(0, 128),
  );
  const brandsAvailable = index !== null && (!large || !!selected.length);
  // Cap the records contributing to brand counts before asking for facets.
  // With no selection, large dictionaries still allow title and SKU search.
  const filter =
    multipleBrands && category && !useCategoryFacet
      ? { category: category.id }
      : large && selected.length === 1
        ? { brand: selected[0] }
        : undefined;
  const options: CmssyCatalogOptions<Models, "product"> = {
    modelSlug: PRODUCT_MODEL,
    locale,
    limit: PAGE_SIZE,
    search: filters.q || undefined,
    sort: filters.sort,
    priceMin: filters.min ?? undefined,
    priceMax: filters.max ?? undefined,
    stockStates: filters.stocks,
    filter,
    scope: multipleBrands
      ? { field: "brand", values: selected }
      : scope
        ? { field: "category", values: scope }
        : undefined,
    facet: useCategoryFacet
      ? { field: "category", values: scope }
      : brandsAvailable
        ? {
            field: "brand",
            values: selected,
            labels: brandLabels(known),
          }
        : undefined,
    retry: retryMode(),
  };
  const requested = listingPage(params.get("page"), PAGE_SIZE);
  let { page, result } = await readPage(options, requested);

  // A published product or facet can point to a brand newer than the cache.
  const refreshed =
    index &&
    (await loadBrandIndex(
      locale,
      result.items.map(({ record }) => record),
      useCategoryFacet ? [] : Object.keys(result.facets.values),
    ));
  const brands = refreshed ?? index;
  const optionsByBrand = brands === index ? known : availableBrands(brands);

  // Labels participate in matching, so a newly resolved brand can add rows.
  // Replay from the original page once, including any page correction.
  if (
    filters.hasSearchTerms &&
    options.facet?.field === "brand" &&
    brands !== index &&
    optionsByBrand.length <= MAX_CATALOG_VALUES &&
    (optionsByBrand.length !== known.length ||
      optionsByBrand.some(
        ({ id, name }) => options.facet?.labels?.[id] !== name.slice(0, 256),
      ))
  ) {
    const facet = { ...options.facet, labels: brandLabels(optionsByBrand) };
    ({ page, result } = await readPage({ ...options, facet }, requested));
  }
  const { facets, total, nextChangeAt, serverTime } = result;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pages = Math.min(pageCount, lastCatalogPage(PAGE_SIZE));

  return {
    ...summary,
    chooseCategory: false as const,
    limited: pages < pageCount,
    page,
    pages,
    total,
    nextChangeAt,
    serverTime,
    brandsAvailable,
    brandLimit: large,
    brandOptions: optionsByBrand.map(({ name, slug }) => ({ name, slug })),
    filters,
    facets: {
      ...facets,
      values: useCategoryFacet
        ? null
        : Object.fromEntries(
            optionsByBrand.flatMap(({ id, slug }) =>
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
      listingProduct(toProduct(record, shop, roles, brands)),
    ),
  };
}

function brandLabels(brands: { id: string; name: string }[]) {
  return Object.fromEntries(
    brands.map(({ id, name }) => [id, name.slice(0, 256)]),
  );
}

async function readPage(
  options: CmssyCatalogOptions<Models, "product">,
  page: number,
) {
  const read = (page: number) =>
    client.commerce.products.catalog({
      ...options,
      offset: (page - 1) * PAGE_SIZE,
    });
  let result = await read(page);
  // If deletions also invalidate the corrective read, fall back to page one.
  // This bounds retries even while a catalogue is shrinking continuously.
  if ((page - 1) * PAGE_SIZE >= result.total && page > 1) {
    page = Math.max(1, Math.ceil(result.total / PAGE_SIZE));
    if (result.total) result = await read(page);
    if ((page - 1) * PAGE_SIZE >= result.total && page > 1) {
      page = 1;
      if (result.total) result = await read(page);
    }
  }
  return { page, result };
}

export type CatalogResult = NonNullable<
  Awaited<ReturnType<typeof loadListing>>
>;
export type CatalogData = Extract<CatalogResult, { chooseCategory: false }>;
