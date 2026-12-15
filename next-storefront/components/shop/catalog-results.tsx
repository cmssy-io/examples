import { Suspense } from "react";
import { loadMegaMenu } from "@/blocks/site-header/load-mega";
import { Catalog } from "@/components/shop/catalog";
import styles from "@/components/shop/catalog.module.css";
import {
  CATALOG_MAX_PAGES,
  CATALOG_PAGE_SIZE,
  PAGE_SIZE,
  type Brand,
  type Category,
} from "@/lib/catalog";
import { loadCategories } from "@/lib/catalog-cached";
import { categoryWithDescendants } from "@/lib/category-tree";
import { channelPrice, listingProduct } from "@/lib/listing";
import { priceChangeDate } from "@/lib/price-overlay";
import { copyFor, fill } from "@/lib/shop-copy";
import { loadPricedProducts } from "@/services/prices";

type Props = {
  locale: string;
  category?: Category | null;
  brand?: Brand;
};

export function CatalogResults(props: Props) {
  return (
    <Suspense
      fallback={
        <div className={styles.grid} aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className={styles.placeholder}>
              <div className={`sf-skel ${styles.thumbLink}`} />
              <div className="sf-skel" />
              <div className="sf-skel" />
            </div>
          ))}
        </div>
      }
    >
      <Results {...props} />
    </Suspense>
  );
}

async function Results({ category, brand, locale }: Props) {
  // Apply pricing and channel visibility before creating the browser's filter index.
  // loadProducts already scans the full category before sorting and slicing.
  const branch = category
    ? categoryWithDescendants(await loadCategories(locale), category.id)
    : [];
  const [categories, result] = await Promise.all([
    loadMegaMenu(locale),
    loadPricedProducts({
      categoryId: branch.length > 1 ? undefined : category?.id,
      categoryIds: branch.length > 1 ? branch : undefined,
      brandId: brand?.id,
      locale,
      limit: CATALOG_MAX_PAGES * CATALOG_PAGE_SIZE,
    }),
  ]);
  const visible = new Set(result.items.map((item) => item.categoryId));
  const changesOn = priceChangeDate(
    channelPrice(result.items),
    result.nextChangeAt,
    locale,
  );
  return (
    <Catalog
      key={category?.id ?? brand?.id ?? "all"}
      products={result.items.map(listingProduct)}
      brandSlug={brand?.slug}
      categories={categories
        .filter((item) => !brand || visible.has(item.id))
        .map(({ slug, name, image }) => ({ slug, name, image }))}
      categorySlug={category?.slug ?? "all"}
      pageSize={PAGE_SIZE}
      priceNotice={
        changesOn
          ? fill(copyFor(locale).priceChangesOn, { date: changesOn })
          : null
      }
    />
  );
}
