"use client";
import type { AstroSiteRoute } from "@cmssy/astro";
import {
  CmssyLazyEditor,
  CmssyLazyLayout,
  type CmssyLazyEditorProps,
} from "@cmssy/react/client";
import { ShopIsland, type ShopState } from "../components/shop/island";

type EditorProps = Omit<CmssyLazyEditorProps, "load"> &
  Pick<AstroSiteRoute, "layouts" | "layoutData" | "pageContext"> & {
    shop: ShopState;
  };

const load = () => import("./blocks");

// Keep the registered relation schema, but let the preview match unsaved
// category IDs against its own menu instead of restoring the saved records.
export async function loadLayoutBlocks() {
  const { blocks } = await load();
  return {
    blocks: blocks.map((block) => {
      if (block.type !== "site-header") return block;
      const props = { ...block.props };
      Reflect.deleteProperty(props, "navCategories");
      return { ...block, props };
    }),
  };
}

export default function CmssyEditor({
  shop,
  layouts,
  layoutData,
  pageContext,
  ...props
}: EditorProps) {
  function region(name: string) {
    return (
      <CmssyLazyLayout
        groups={layouts}
        region={name}
        page={pageContext}
        locale={props.locale}
        defaultLocale={props.defaultLocale}
        enabledLocales={props.enabledLocales}
        edit={props.edit}
        data={layoutData[name]?.data}
        resolvedContent={layoutData[name]?.content}
        load={loadLayoutBlocks}
      />
    );
  }
  return (
    <ShopIsland state={shop}>
      {region("header")}
      <main className="shop-main">
        <CmssyLazyEditor {...props} load={load} />
      </main>
      {region("footer")}
    </ShopIsland>
  );
}
