"use client";

import {
  CmssyLazyLayout,
  type CmssyLazyLayoutProps,
} from "@cmssy/react/client";

// The layout bridge receives unsaved relation IDs, but the SDK normalizes
// them back to the last resolved records. The header already has its catalog
// and can match IDs directly. Keep the editor manifest and server schema intact.
async function loadLayoutBlocks() {
  const { blocks } = await import("./blocks");
  return {
    blocks: blocks.map((block) => {
      if (block.type !== "site-header") return block;
      const props = { ...block.props };
      Reflect.deleteProperty(props, "navCategories");
      return { ...block, props };
    }),
  };
}

// The header and the footer are cmssy layout blocks. Rendered server-side they
// are just markup - the editor can select them but has no fields to show. This
// mounts them through the edit bridge instead, so they are editable like any
// other block.
export function EditableLayout(props: Omit<CmssyLazyLayoutProps, "load">) {
  return <CmssyLazyLayout {...props} load={loadLayoutBlocks} />;
}
