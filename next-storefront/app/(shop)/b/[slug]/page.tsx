import { canResizeImage } from "@cmssy/next/image-loader";
import type { RouteQuery } from "@/lib/product-route";
import Image from "next/image";
import { notFound } from "next/navigation";
import { loadBrandBySlug } from "@/lib/catalog-cached";
import { CatalogResults } from "@/components/shop/catalog-results";
import { shopLocale } from "@/lib/locale";
import { copyFor } from "@/lib/shop-copy";
import { pageTitle } from "@/services/site";
import styles from "@/components/shop/catalog.module.css";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { locale } = await shopLocale();
  const brand = await loadBrandBySlug(slug, locale);
  if (!brand) {
    return { title: await pageTitle(copyFor(locale).brandNotFound) };
  }
  return {
    title: await pageTitle(brand.name),
    description: brand.description?.slice(0, 160),
  };
}

export default async function BrandPage({
  params,
  searchParams,
}: {
  searchParams: Promise<RouteQuery>;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { locale } = await shopLocale();
  const brand = await loadBrandBySlug(slug, locale);
  if (!brand) notFound();

  const copy = copyFor(locale);
  return (
    <>
      {brand.logo ? (
        <Image
          src={brand.logo}
          alt=""
          width={148}
          height={56}
          className={styles.logo}
          unoptimized={!canResizeImage(brand.logo)}
        />
      ) : null}
      <h1 style={{ marginTop: 0 }}>{brand.name}</h1>
      {brand.country ? <p className="shop-muted">{brand.country}</p> : null}
      {brand.description ? <p>{brand.description}</p> : null}
      {brand.website ? (
        <p>
          <a href={brand.website} target="_blank" rel="noopener noreferrer">
            {copy.brandWebsite}
          </a>
        </p>
      ) : null}

      <CatalogResults
        searchParams={searchParams}
        brand={brand}
        locale={locale}
      />
    </>
  );
}
