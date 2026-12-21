import type { AstroSiteRoute } from "@cmssy/astro";
import { LocaleProvider, type ShopLocation } from "./shop/locale-ui";

export function Blocks({
  route,
  location,
}: {
  route: AstroSiteRoute;
  location: ShopLocation;
}) {
  return (
    <LocaleProvider value={location}>
      <route.Content />
    </LocaleProvider>
  );
}
