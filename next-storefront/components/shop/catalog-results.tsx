import { Suspense } from "react";
import { loadMegaMenu } from "@/blocks/site-header/load-mega";
import { Catalog } from "@/components/shop/catalog";
import styles from "@/components/shop/catalog.module.css";
import { queryString, type RouteQuery } from "@/lib/product-route";
import { needsSubcategory, type Brand, type Category } from "@/lib/catalog";
import { loadCategories } from "@/lib/catalog-cached";
import { categoryWithDescendants } from "@/lib/category-tree";
import Link from "next/link";
import { localePath, shopLocale } from "@/lib/locale";
import {
  channelPrice,
  listingProduct,
  narrowCategoryPath,
} from "@/lib/listing";
import { priceChangeDate } from "@/lib/price-overlay";
import { copyFor, fill } from "@/lib/shop-copy";
import { loadPricedProducts } from "@/services/prices";

type Props = {
  searchParams: Promise<RouteQuery>;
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

async function Results({ category, brand, locale, searchParams }: Props) {
  const params = new URLSearchParams(queryString(await searchParams));
  const allCategories = category ? await loadCategories(locale) : [];
  const branch = category
    ? categoryWithDescendants(allCategories, category.id)
    : [];
  if (
    category &&
    (await needsSubcategory(
      branch.length,
      allCategories.length,
      params,
      locale,
    ))
  ) {
    const { defaultLocale } = await shopLocale();
    return (
      <>
        <p>{copyFor(locale).narrowCategory}</p>
        <ul>
          {allCategories
            .filter((item) => item.parentId === category.id)
            .map((item) => (
              <li key={item.id}>
                <Link
                  href={localePath(
                    narrowCategoryPath(item.slug, params.toString()),
                    locale,
                    defaultLocale,
                  )}
                >
                  {item.name}
                </Link>
              </li>
            ))}
        </ul>
      </>
    );
  }
  const [categories, result] = await Promise.all([
    loadMegaMenu(locale),
    loadPricedProducts({
      categoryId: branch.length > 1 ? undefined : category?.id,
      categoryIds: branch.length > 1 ? branch : undefined,
      brandId: brand?.id,
      locale,
      params,
    }),
  ]);
  const { items, nextChangeAt, serverTime, ...summary } = result;
  const changesOn = priceChangeDate(channelPrice(items), nextChangeAt, locale);
  return (
    <Catalog
      key={category?.id ?? brand?.id ?? "all"}
      products={items.map(listingProduct)}
      brandSlug={brand?.slug}
      categories={categories.map(({ slug, name, image }) => ({
        slug,
        name,
        image,
      }))}
      categoryName={category?.name}
      categorySlug={category?.slug ?? "all"}
      summary={summary}
      nextChangeAt={nextChangeAt}
      serverTime={serverTime}
      priceNotice={
        changesOn
          ? fill(copyFor(locale).priceChangesOn, { date: changesOn })
          : null
      }
    />
  );
}
