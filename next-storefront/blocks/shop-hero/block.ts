import { defineBlock } from "@cmssy/react";
import ShopHero, { shopHeroProps } from "./ShopHero";

export const shopHeroBlock = defineBlock({
  type: "shop-hero",
  label: "Shop hero",
  component: ShopHero,
  props: shopHeroProps,
  loader: async ({ context }) => {
    const { loadMegaMenu } = await import("../site-header/load-mega");
    const categories = await loadMegaMenu(context?.locale.current);
    const category = categories.find((item) => item.slug === "bearings");
    return {
      category: category ? { name: category.name, slug: category.slug } : null,
    };
  },
});
