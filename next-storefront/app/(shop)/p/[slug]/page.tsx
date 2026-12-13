import { notFound, permanentRedirect } from "next/navigation";
import { loadProductBySlug } from "@/lib/catalog-product";
import { shopLocale } from "@/lib/locale";
import { productUrl, type RouteQuery } from "@/lib/product-route";

export const dynamic = "force-dynamic";

export default async function ProductShortLink({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RouteQuery>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const { locale, defaultLocale } = await shopLocale();
  const product = await loadProductBySlug(slug, locale);
  if (!product) notFound();

  permanentRedirect(productUrl(product.path, query, locale, defaultLocale));
}
