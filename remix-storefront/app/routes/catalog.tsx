export { revalidateCatalog as shouldRevalidate } from "../lib/catalog-navigation";
import { data } from "react-router";
import { Catalog } from "../components/shop/catalog";
import { ShopErrorBoundary } from "../components/shop/shop-error";
import { shopRouteLocale } from "../lib/locale";
import { copyFor } from "../lib/shop-copy";
import { loadListing } from "../services/listing";
import type { Route } from "./+types/catalog";

export async function loader({ request, params }: Route.LoaderArgs) {
  const { locale, defaultLocale } = await shopRouteLocale(request, params);
  const listing = await loadListing(params.slug ?? "all", locale);
  if (!listing) throw data(null, { status: 404 });
  return { locale, defaultLocale, ...listing };
}

export function meta({ loaderData }: Route.MetaArgs) {
  if (!loaderData) return [];
  const copy = copyFor(loaderData.locale);
  const name = loaderData.category?.name ?? copy.allProducts;
  return [{ title: `${name} - MACHTEC` }];
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  return <ShopErrorBoundary error={error} />;
}

export default function CategoryPage({ loaderData }: Route.ComponentProps) {
  return <Catalog key={loaderData.categorySlug} {...loaderData} />;
}
