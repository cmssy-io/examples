import { notFound, permanentRedirect } from "next/navigation";
import { ProductView, productMetadata } from "@/components/shop/product-view";
import { loadProductWithDraft } from "@/lib/catalog-product";
import { shopLocale } from "@/lib/locale";
import {
  productRedirect,
  requestedProductSlug,
  type RouteQuery,
} from "@/lib/product-route";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ path: string[] }>;
}) {
  const { path } = await params;
  return productMetadata(requestedProductSlug(path));
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ path: string[] }>;
  searchParams: Promise<RouteQuery>;
}) {
  const [{ path }, query] = await Promise.all([params, searchParams]);
  const { locale, defaultLocale } = await shopLocale();
  const loaded = await loadProductWithDraft(requestedProductSlug(path), locale);
  if (!loaded) notFound();
  const { product, applied } = loaded;

  const target = productRedirect({
    segments: path,
    canonical: product.path,
    query,
    locale,
    defaultLocale,
  });
  if (target) permanentRedirect(target);

  return <ProductView product={product} applied={applied} />;
}
