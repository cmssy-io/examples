import { useShopSearch } from "./locale-ui";
import { listingQuery, type Patch } from "../../lib/listing";

export function useListing() {
  const params = useShopSearch();
  function updateListing(patch: Patch, replace = false) {
    const query = listingQuery(window.location.search, patch);
    if (query === window.location.search.slice(1)) return;
    const href = window.location.pathname + (query ? "?" + query : "");
    if (replace) window.history.replaceState(null, "", href);
    else window.history.pushState(null, "", href);
    window.dispatchEvent(new Event("shop:search"));
    const start = document.getElementById("listing-start");
    if (start && start.getBoundingClientRect().top < 0) start.scrollIntoView();
  }
  return { params, updateListing };
}
