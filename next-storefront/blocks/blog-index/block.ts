import { defineBlock } from "@cmssy/react";
import BlogIndex, { blogIndexProps } from "./BlogIndex";

export const blogIndexBlock = defineBlock({
  type: "blog-index",
  label: "Blog index",
  component: BlogIndex,
  props: blogIndexProps,
  loader: async ({ content, context }) => {
    const parentSlug = content.parentPage?.slug;
    if (!parentSlug) return null;
    const { loadPosts } = await import("./load-posts");
    return loadPosts({
      parentSlug,
      locale: context?.locale.current,
      limit: Number(content.postsPerPage) || 20,
    });
  },
});
