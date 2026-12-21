import { MAX_CATALOG_VALUES } from "../lib/listing";
import { categoryWithDescendants } from "../lib/category-tree";
import { loadCategories, loadProducts } from "../services/catalog";
import { resolveSiteLocales } from "../services/site";

export async function loadMegaMenu(locale?: string) {
  const categories = await loadCategories(locale);
  return categories.map(({ id, name, slug, parentId, image, code }) => ({
    id,
    name,
    slug,
    parentId,
    image,
    code: code ?? slug.slice(0, 3).toUpperCase(),
  }));
}

export type MegaCategory = Awaited<ReturnType<typeof loadMegaMenu>>[number];

async function preview(categoryIds: string[], locale: string) {
  const { items, total } = await loadProducts({
    categoryIds,
    locale,
    limit: 8,
  });
  const brands = new Map(
    items.flatMap(({ brand }) => (brand ? [[brand.id, brand] as const] : [])),
  );
  return {
    count: total,
    lines: items.map(({ slug, title }) => ({ slug, title })),
    brands: Array.from(brands.values()).slice(0, 5),
    image: items[0]?.image ?? null,
  };
}

export type MenuPreview = Awaited<ReturnType<typeof preview>>;

// Load just the highlighted branch when the menu opens.
export async function menuPreview(request: Request) {
  const params = new URL(request.url).searchParams;
  const locale = params.get("locale");
  if (!locale || !(await resolveSiteLocales()).locales.includes(locale))
    return new Response(null, { status: 400 });
  const categories = await loadCategories(locale);
  const category = categories.find(({ id }) => id === params.get("category"));
  if (!category) return new Response(null, { status: 404 });
  const ids = categoryWithDescendants(categories, category.id);
  if (ids.length > MAX_CATALOG_VALUES)
    return new Response(null, { status: 422 });
  return Response.json(await preview(ids, locale));
}
