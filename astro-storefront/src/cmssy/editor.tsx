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
        load={load}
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
