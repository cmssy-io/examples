import type { MediaLike } from "@cmssy/core";

export const PRODUCT_MODEL = "product";
export const CATEGORY_MODEL = "category";

// This SPA only needs a small projection of the demo workspace's models.
export interface CatalogModels {
  category: {
    name: string;
    slug: string;
    image?: MediaLike;
    parent?: string;
    code?: string;
    description?: string;
    sortOrder?: number;
  };
  product: {
    title: string;
    slug: string;
    sku?: string;
    price?: number;
    image?: MediaLike;
    brand?: string;
    category?: string;
    description?: string;
  };
  brand: { name: string };
}
