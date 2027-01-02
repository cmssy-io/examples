import { Fragment } from "react";
import { draftMode } from "next/headers";
import { notFound } from "next/navigation";
import Link from "next/link";
import sanitizeHtml from "sanitize-html";
import type { CmssyRecordDraftResult } from "@cmssy/core";
import { resolveEditorOrigin } from "@cmssy/next";
import { CmssyRecordDraftPreview } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import type { Product } from "@/lib/catalog";
import { loadCategories } from "@/lib/catalog-cached";
import { loadProductBySlug, visibleDraft } from "@/lib/catalog-product";
import { categoryChain } from "@/lib/category-tree";
import { BuyBox } from "@/components/shop/buy-box";
import { ProductDocuments } from "@/components/shop/product-documents";
import { ProductGallery } from "@/components/shop/product-gallery";
import { ProductHeading } from "@/components/shop/product-heading";
import { skuCode } from "@/components/shop/ui/image-placeholder";
import { localePath, shopLocale } from "@/lib/locale";
import { productOutOfStock } from "@/lib/variants";
import { copyFor, unitLabel } from "@/lib/shop-copy";
import styles from "@/components/shop/product-detail.module.css";
import { siteUrl } from "@/lib/site-url";
import { pageTitle } from "@/services/site";
import { priceProduct } from "@/services/prices";
import { priceChangeDate } from "@/lib/price-overlay";

export async function productMetadata(slug: string) {
  const { locale, defaultLocale } = await shopLocale();
  const product = await loadProductBySlug(slug, locale);
  if (!product) {
    return { title: await pageTitle(copyFor(locale).productNotFound) };
  }
  return {
    title: await pageTitle(`${product.title} (${product.sku})`),
    alternates: { canonical: siteUrl() + localePath(product.path, locale, defaultLocale) },
    description: product.description
      ? sanitizeHtml(product.description, { allowedTags: [] }).slice(0, 160)
      : undefined,
  };
}

export async function ProductView({
  product: catalogProduct,
  applied,
}: {
  product: Product;
  applied?: CmssyRecordDraftResult;
}) {
  const { locale, defaultLocale } = await shopLocale();
  const categories = await loadCategories(locale);
  const href = (path: string) => localePath(path, locale, defaultLocale);
  const copy = copyFor(locale);

  const { product, overlay, sold } = await priceProduct(catalogProduct, locale);
  if (!sold) notFound();
  const priceChangesOn = priceChangeDate(
    product.pricing,
    overlay?.nextChangeAt ?? null,
    locale,
  );

  const trail = categoryChain(categories, product.categoryId);
  const category = trail.at(-1);
  const specs = product.specs;
  const outOfStock = productOutOfStock(product);
  const editorOrigin = (await draftMode()).isEnabled
    ? resolveEditorOrigin(cmssy.editorOrigin)
    : undefined;

  return (
    <>
      <CmssyRecordDraftPreview
        editorOrigin={editorOrigin}
        applied={visibleDraft(product, applied)}
      />
      <nav className={styles.crumbs} aria-label={copy.breadcrumbAria}>
        <Link href={href("/")}>{copy.shop}</Link> /{" "}
        {trail.map((item) => (
          <Fragment key={item.id}>
            <Link href={href(`/c/${item.slug}`)}>{item.name}</Link> /{" "}
          </Fragment>
        ))}
        <span>{product.title}</span>
      </nav>

      <div className={styles.layout}>
        <ProductGallery
          images={
            product.gallery.length
              ? product.gallery
              : product.image
                ? [product.image]
                : []
          }
          code={skuCode(product.sku)}
          alt={product.title}
          outOfStock={outOfStock}
          outOfStockLabel={copy.outOfStock}
          video={product.video}
        />

        <div>
          <span className={styles.sku}>{product.sku}</span>
          <ProductHeading key={product.sku} sku={product.sku} title={product.title} />
          {product.brand ? (
            <p className={styles.brand}>
              {copy.by}{" "}
              <Link href={href(`/b/${product.brand.slug}`)}>
                {product.brand.name}
              </Link>
            </p>
          ) : null}

          <BuyBox
            product={product}
            categorySlug={category?.slug ?? null}
            priceChangesOn={priceChangesOn}
          />
        </div>
      </div>

      <div className={styles.details}>
        {product.description ? (
          <div
            className={styles.prose}
            dangerouslySetInnerHTML={{
              __html: sanitizeHtml(product.description),
            }}
          />
        ) : null}

        {specs ? (
          <section>
            <h2 className={styles.sectionTitle}>{copy.technicalData}</h2>
            <table className={styles.specs}>
              <tbody>
                {specs.material ? (
                  <tr>
                    <th scope="row">{copy.material}</th>
                    <td>{specs.material}</td>
                  </tr>
                ) : null}
                {specs.dimensions ? (
                  <tr>
                    <th scope="row">{copy.dimensions}</th>
                    <td>{specs.dimensions}</td>
                  </tr>
                ) : null}
                {specs.weightKg ? (
                  <tr>
                    <th scope="row">{copy.weight}</th>
                    <td>{specs.weightKg.toLocaleString(locale)} kg</td>
                  </tr>
                ) : null}
                {specs.standard ? (
                  <tr>
                    <th scope="row">{copy.standard}</th>
                    <td>{specs.standard}</td>
                  </tr>
                ) : null}
                {specs.operatingTemp ? (
                  <tr>
                    <th scope="row">{copy.operatingTemperature}</th>
                    <td>{specs.operatingTemp}</td>
                  </tr>
                ) : null}
                <tr>
                  <th scope="row">{copy.unit}</th>
                  <td>{unitLabel(product.unit, copy)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        ) : null}

        <ProductDocuments
          documents={product.documents}
          title={copy.documents}
        />
      </div>
    </>
  );
}
