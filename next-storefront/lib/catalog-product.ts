import { cache } from "react";
import type { CmssyRecordDraftResult } from "@cmssy/core";
import { withCmssyRecordDraft } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { loadProductBySlug as loadProductBySlugOnce, type Product } from "./catalog";
import { loadCategories } from "./catalog-cached";

export interface ProductWithDraft {
  product: Product;
  applied: CmssyRecordDraftResult | undefined;
}

export const loadProductWithDraft = cache(
  async (slug: string, locale?: string): Promise<ProductWithDraft | null> => {
    let applied: CmssyRecordDraftResult | undefined;
    const product = await loadProductBySlugOnce(
      slug,
      locale,
      async (record) => {
        const draft = await withCmssyRecordDraft(cmssy, record, { locale });
        applied = draft.applied;
        return draft.record;
      },
      loadCategories,
    );
    return product ? { product, applied } : null;
  },
);

export async function loadProductBySlug(
  slug: string,
  locale?: string,
): Promise<Product | null> {
  return (await loadProductWithDraft(slug, locale))?.product ?? null;
}
