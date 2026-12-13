import { notFound, permanentRedirect } from "next/navigation";
import { ProductView, productMetadata } from "@/components/shop/product-view";
import { loadProductBySlug } from "@/lib/catalog-product";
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
  const product = await loadProductBySlug(requestedProductSlug(path), locale);
  if (!product) notFound();

  const target = productRedirect({
    segments: path,
    canonical: product.path,
    query,
    locale,
    defaultLocale,
  });
  if (target) permanentRedirect(target);

  return <ProductView product={product} />;
}
