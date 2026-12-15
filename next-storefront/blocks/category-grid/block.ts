import { defineBlock } from "@cmssy/react";
import CategoryGrid, { categoryGridProps } from "./CategoryGrid";

export const categoryGridBlock = defineBlock({
  type: "category-grid",
  label: "Category grid",
  component: CategoryGrid,
  props: categoryGridProps,
  loader: async ({ context }) => {
    const { loadMegaMenu } = await import("../site-header/load-mega");
    const categories = await loadMegaMenu(context?.locale.current);
    return {
      items: categories.map(({ id, slug, name, image, code }) => ({
        id,
        slug,
        name,
        image,
        code,
      })),
    };
  },
});
