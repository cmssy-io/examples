import type { Models, ProductData } from "@/graphql/models";

type StarterSlug = "products" | `products-${number}`;
type StarterData = Pick<
  ProductData,
  "sku" | "image" | "description" | "price" | "inventory"
> & { name: string };
export type ShopModels = Models & {
  phones: {
    data: { name: string };
    filter: { name?: string };
    sort: "name";
    relations: Record<never, never>;
  };
} & Record<
    StarterSlug,
    {
      data: StarterData;
      filter: { sku?: string; compatible?: string };
      relations: Record<never, never>;
    }
  >;

function productModel(value?: string): "product" | StarterSlug {
  if (!value) return "product";
  if (!/^products(?:-(?:[2-9]|10))?$/.test(value))
    throw new Error(
      "Expected the product starter slug (products or products-2 through products-10)",
    );
  return value as StarterSlug;
}

export const PRODUCT_MODEL = productModel(
  process.env.NEXT_PUBLIC_CMSSY_STARTER_MODEL,
);
export const STARTER_CATALOG = PRODUCT_MODEL !== "product";
export const PHONE_FILTER =
  STARTER_CATALOG &&
  process.env.NEXT_PUBLIC_CMSSY_COMPATIBILITY_MODEL === "phones";
export const CATEGORY_MODEL = "category";
export const BRAND_MODEL = "brand";

export function productName(data: unknown) {
  return STARTER_CATALOG
    ? (data as StarterData).name
    : (data as ProductData).title;
}

export function productSlug(id: string, data: unknown): string {
  return STARTER_CATALOG ? id : (data as ProductData).slug || id;
}
