export function compareProducts(locale: string, sort?: string) {
  const ascending = sort === "price" || sort === "price_asc";
  const descending = sort === "-price" || sort === "price_desc";
  const collator = new Intl.Collator(locale, { numeric: true });
  type Product = { title: string; price: number | null };
  return (a: Product, b: Product) => {
    if (ascending || descending) {
      const delta = (a.price ?? 0) - (b.price ?? 0);
      if (delta) return ascending ? delta : -delta;
    }
    return collator.compare(a.title, b.title);
  };
}
