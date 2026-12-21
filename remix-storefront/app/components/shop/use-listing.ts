import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { listingUpdates } from "../../lib/listing";
import type { CatalogData } from "../../services/listing";

export function useListing(filters: CatalogData["filters"]) {
  const [params, setParams] = useSearchParams();
  const update = useMemo(
    () => listingUpdates(params.toString(), filters),
    [params, filters],
  );
  function updateListing(
    change: Parameters<typeof update>[0],
    replace = false,
  ) {
    const query = update(change);
    if (query === undefined) return;
    void setParams(query, { replace, preventScrollReset: true });
    const start = document.getElementById("listing-start");
    if (start && start.getBoundingClientRect().top < 0) start.scrollIntoView();
  }
  return { params, updateListing };
}
export type UpdateListing = ReturnType<typeof useListing>["updateListing"];
