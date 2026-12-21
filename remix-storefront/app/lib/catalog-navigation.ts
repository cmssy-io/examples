import type { ShouldRevalidateFunction } from "react-router";

// Only the catalog loader needs to revalidate as the search query changes.
// Shared layouts can keep the existing cart and navigation.
export const revalidateCatalog: ShouldRevalidateFunction = ({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}) => {
  if (
    !formMethod &&
    currentUrl.pathname === nextUrl.pathname &&
    /\/c\/[^/]+\/?$/.test(nextUrl.pathname) &&
    currentUrl.search !== nextUrl.search
  )
    return false;
  return defaultShouldRevalidate;
};
