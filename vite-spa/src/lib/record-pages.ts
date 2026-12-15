/** Read complete model pages, including partially filled intermediate pages. */
export async function readRecordPages<T extends { id: string }>(
  fetchPage: (
    offset: number,
  ) => Promise<
    { items: T[]; hasMore: boolean; total?: number } | null | undefined
  >,
): Promise<T[]> {
  // Inserts may overlap pages and deletes may skip rows without duplicates.
  // Restart once rather than publishing duplicate rows or a partial catalog.
  for (let attempt = 0; attempt < 2; attempt++) {
    const items: T[] = [];
    let expected: number | undefined;
    const seen = new Set<string>();
    for (;;) {
      const page = await fetchPage(items.length);
      if (!page) break;
      expected ??= page.total;
      if (expected !== page.total) break;
      if (!page.items.length) {
        if (!items.length && !page.hasMore && !expected) return [];
        break;
      }
      for (const row of page.items) seen.add(row.id);
      if (seen.size !== items.length + page.items.length) break;
      items.push(...page.items);
      if (!page.hasMore) {
        if (expected !== undefined && items.length !== expected) break;
        return items;
      }
      if (expected !== undefined && items.length >= expected) break;
    }
  }
  throw new Error("Missing or repeated catalog page");
}
