import { useShopSearch } from "./locale-ui";
import { listingQuery, type Patch } from "../../lib/listing";

export function useListing() {
  const params = useShopSearch();
  function updateListing(patch: Patch, replace = false) {
    const query = listingQuery(window.location.search, patch);
    if (query === window.location.search.slice(1)) return;
    const href = window.location.pathname + (query ? "?" + query : "");
    if (replace) window.location.replace(href);
    else window.location.assign(href);
  }
  return { params, updateListing };
}
