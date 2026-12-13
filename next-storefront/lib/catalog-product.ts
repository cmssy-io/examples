import { cache } from "react";
import { applyCmssyRecordDraft } from "@cmssy/next/server";
import { cmssy } from "@/cmssy.config";
import { loadProductBySlug as loadProductBySlugOnce } from "./catalog";

export const loadProductBySlug = cache((slug: string, locale?: string) =>
  loadProductBySlugOnce(slug, locale, (record) =>
    applyCmssyRecordDraft(cmssy, record, { locale }),
  ),
);
