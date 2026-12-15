/** Read complete model pages, including partially filled intermediate pages. */
export async function readRecordPages<T extends { id: string }>(
  fetchPage: (
    offset: number,
  ) => Promise<{ items: T[]; hasMore: boolean } | null | undefined>,
): Promise<T[]> {
  // An insert during offset pagination can move an item onto the next page.
  // Restart once rather than publishing duplicate rows or a partial catalog.
  for (let attempt = 0; attempt < 2; attempt++) {
    const items: T[] = [];
    const seen = new Set<string>();
    for (;;) {
      const page = await fetchPage(items.length);
      if (!page?.items.length) {
        if (!items.length && !page?.hasMore) return [];
        break;
      }
      for (const row of page.items) seen.add(row.id);
      if (seen.size !== items.length + page.items.length) break;
      items.push(...page.items);
      if (!page.hasMore) return items;
    }
  }
  throw new Error("Missing or repeated catalog page");
}
