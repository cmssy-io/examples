export function catalogSort(sort?: string) {
  if (sort === "price" || sort === "price_asc") return "price";
  if (sort === "-price" || sort === "price_desc") return "-price";
  return "title";
}
