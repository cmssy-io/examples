import { CmssyLazyEditor, CmssyLazyLayout } from "@cmssy/react/client";
import type { SitePageData } from "@cmssy/remix";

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

export function CmssyEditor({ route }: { route: SitePageData }) {
  const { edit, locale, defaultLocale, enabledLocales } = route;
  if (!edit) return null;
  const shared = { edit, locale, defaultLocale, enabledLocales, load };
  const region = (name: string) => (
    <CmssyLazyLayout
      {...shared}
      load={loadLayoutBlocks}
      groups={route.layouts}
      region={name}
      page={route.pageContext}
      data={route.layoutData[name]?.data}
      resolvedContent={route.layoutData[name]?.content}
    />
  );

  return (
    <div className="shop-scope">
      {region("header")}
      <main className="shop-main">
        <CmssyLazyEditor
          {...shared}
          page={route.page}
          data={route.blockData}
          resolvedContent={route.blockContent}
          forms={route.forms}
        />
      </main>
      {region("footer")}
    </div>
  );
}
