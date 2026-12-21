import type { RouteQuery } from "@/lib/product-route";
import { notFound } from "next/navigation";
import { CatalogResults } from "@/components/shop/catalog-results";
import { loadCategories } from "@/lib/catalog-cached";
import { shopLocale } from "@/lib/locale";
import { copyFor } from "@/lib/shop-copy";
import { pageTitle } from "@/services/site";

export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<RouteQuery>;
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props) {
  const [{ slug }, { locale }] = await Promise.all([params, shopLocale()]);
  const category =
    slug === "all"
      ? null
      : (await loadCategories(locale)).find((item) => item.slug === slug);
  return {
    title: await pageTitle(category?.name ?? copyFor(locale).allProducts),
    description: category?.description ?? undefined,
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ slug }, { locale }] = await Promise.all([params, shopLocale()]);
  const category =
    slug === "all"
      ? null
      : (await loadCategories(locale)).find((item) => item.slug === slug);
  if (category === undefined) notFound();

  return (
    <>
      <h1>{category?.name ?? copyFor(locale).allProducts}</h1>
      {category?.description && (
        <p className="shop-muted">{category.description}</p>
      )}
      <CatalogResults
        searchParams={searchParams}
        category={category}
        locale={locale}
      />
    </>
  );
}
