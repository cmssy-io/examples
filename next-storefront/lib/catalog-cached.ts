import { cache } from "react";
import {
  loadBrandBySlug as loadBrandBySlugOnce,
  loadCategories as loadCategoriesOnce,
} from "./catalog";

export const loadBrandBySlug = cache(loadBrandBySlugOnce);
export const loadCategories = cache(loadCategoriesOnce);
