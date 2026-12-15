import { useSearchParams } from "react-router";
import { listingQuery, type Patch } from "../../lib/listing";

export function useListing() {
  const [params, setParams] = useSearchParams();
  function updateListing(patch: Patch, replace = false) {
    const query = listingQuery(window.location.search, patch);
    if (query === window.location.search.slice(1)) return;
    void setParams(query, { replace, preventScrollReset: true });
    const start = document.getElementById("listing-start");
    if (start && start.getBoundingClientRect().top < 0) start.scrollIntoView();
  }
  return { params, updateListing };
}
