import { cache } from "react";
import type { CmssyRecordDraftResult } from "@cmssy/core";
import { withCmssyRecordDraft } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import {
  loadProductBySlug as loadProductBySlugOnce,
  type Product,
} from "./catalog";
import { showsGrossLine } from "./price-overlay";
import { loadCategories } from "./catalog-cached";

export interface ProductWithDraft {
  product: Product;
  applied: CmssyRecordDraftResult | undefined;
}

export function visibleDraft(
  product: Product,
  applied?: CmssyRecordDraftResult,
): CmssyRecordDraftResult | undefined {
  if (!applied) return;
  const fields = applied.fields.filter((key) => {
    if (key === "inventory") return !product.hasVariants;
    if (key === "taxRate" || key === "taxRateId")
      return showsGrossLine(product.pricing);
    if (key === "price") return !product.hasVariants && !product.pricing;
    return true;
  });
  return { ...applied, fields };
}

export const loadProductWithDraft = cache(
  async (slug: string, locale?: string): Promise<ProductWithDraft | null> => {
    let applied: CmssyRecordDraftResult | undefined;
    const product = await loadProductBySlugOnce(
      slug,
      locale,
      async (record, tax) => {
        // Inventory can be cleared and legacy tax roles can be select IDs.
        // Leave price numeric so the SDK verifies its canonical amount.
        const stored = record.data as Record<string, unknown>;
        const input = { ...stored };
        const numeric = ["inventory", "taxRate"];
        for (const key of numeric) {
          if (typeof input[key] === "number") input[key] = String(input[key]);
        }
        const draft = await withCmssyRecordDraft(
          cmssy,
          { ...record, data: input },
          { locale, numericFields: ["price"] },
        );
        applied = draft.applied;
        if (!applied?.fields.length) return record;
        const data = { ...draft.record.data };
        for (const key of numeric) {
          if (!applied.fields.includes(key)) {
            if (key in stored) data[key] = stored[key];
            continue;
          }
          if (key === "inventory" && data[key] === "") {
            data[key] = null;
            continue;
          }
          // A select stores a tax rate id, older models store a percentage.
          const value = Number(data[key]);
          if (
            key === "taxRate" &&
            (typeof stored[key] === "string" ||
              (stored[key] == null && tax?.rates.has(String(data[key]))) ||
              !Number.isFinite(value))
          )
            continue;
          data[key] = value;
        }
        // The API already deducted reservations before signing the preview.
        const available =
          !record.variantCount && applied.fields.includes("inventory")
            ? typeof data.inventory === "number"
              ? data.inventory
              : null
            : record.available;
        return { ...record, data, available };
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
