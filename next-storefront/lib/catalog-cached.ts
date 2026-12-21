import { cache } from "react";
import { loadBrandBySlug as loadBrandBySlugOnce } from "./catalog";

export { loadCategories } from "./catalog";
export const loadBrandBySlug = cache(loadBrandBySlugOnce);
