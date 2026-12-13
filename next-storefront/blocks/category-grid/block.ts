import { defineBlock } from "@cmssy/react";
import CategoryGrid, { categoryGridProps } from "./CategoryGrid";

export const categoryGridBlock = defineBlock({
  type: "category-grid",
  label: "Category grid",
  component: CategoryGrid,
  props: categoryGridProps,
  loader: async ({ context }) => {
    const [{ loadCategories }, { leafCategories }] = await Promise.all([
      import("@/lib/catalog-cached"),
      import("@/lib/category-tree"),
    ]);
    return {
      items: leafCategories(await loadCategories(context?.locale.current)),
    };
  },
});
