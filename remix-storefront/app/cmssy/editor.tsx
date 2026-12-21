import { CmssyLazyEditor, CmssyLazyLayout } from "@cmssy/react/client";
import type { SitePageData } from "@cmssy/remix";

const load = () => import("./blocks");

export function CmssyEditor({ route }: { route: SitePageData }) {
  const { edit, locale, defaultLocale, enabledLocales } = route;
  if (!edit) return null;
  const shared = { edit, locale, defaultLocale, enabledLocales, load };
  const region = (name: string) => (
    <CmssyLazyLayout
      {...shared}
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
