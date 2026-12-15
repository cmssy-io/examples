/** Read complete model pages, including partially filled intermediate pages. */
export async function readRecordPages<T extends { id: string }>(
  fetchPage: (
    offset: number,
  ) => Promise<{ items: T[]; hasMore: boolean } | null | undefined>,
): Promise<T[]> {
  const items: T[] = [];
  const starts = new Set<string>();
  for (;;) {
    const page = await fetchPage(items.length);
    const first = page?.items[0];
    if (!page || !first) {
      if (items.length || page?.hasMore)
        throw new Error("Missing catalog page");
      return items;
    }
    if (starts.has(first.id)) throw new Error("Repeated catalog page");
    starts.add(first.id);
    items.push(...page.items);
    if (!page.hasMore) return items;
  }
}
