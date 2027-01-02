// Both sitemap modes must skip records the starter route cannot resolve.
/** @param {unknown} data */
export function starterSku(data) {
  if (!data || typeof data !== "object" || !("sku" in data)) return null;
  const { sku } = data;
  return typeof sku === "string" && sku.trim() ? sku : null;
}
