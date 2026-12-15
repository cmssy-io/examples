import type { ShouldRevalidateFunction } from "react-router";

// The hydrated catalog already holds the entire category. Changing its query
// shouldn't reload the page, cart and layout on every keystroke.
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
