export function catalogLink(category?: string, product?: string) {
  const params = new URLSearchParams();
  if (category && category !== "all") params.set("category", category);
  if (product) params.set("product", product);
  return "#catalog" + (params.size ? "?" + params.toString() : "");
}

export function link(url: string, pl: boolean) {
  if (url.startsWith("/c/")) return catalogLink(url.slice(3));
  if (url.startsWith("/p/")) return catalogLink(undefined, url.slice(3));
  if (url === "/quick-order") return "#catalog?search";
  if (pl && /^\/(?!\/|pl(?:\/|$))/.test(url))
    return url === "/" ? "/pl" : "/pl" + url;
  return url;
}
export function supported(url: string) {
  return !/^\/(account|cart|checkout)(?:[/?#]|$)/.test(url);
}
