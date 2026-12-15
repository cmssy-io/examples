type FetchPage<T> = (
  offset: number,
) => Promise<
  { items: T[]; hasMore: boolean; total?: number } | null | undefined
>;

async function scan<T extends { id: string }>(fetchPage: FetchPage<T>) {
  const items: T[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (;;) {
    const page = await fetchPage(items.length);
    if (!page) return null;
    const first = items.length === 0;
    if (first) total = page.total;
    if (
      page.total !== total ||
      (!page.items.length && (!first || page.hasMore))
    )
      return null;

    for (const row of page.items) {
      if (seen.has(row.id)) return null;
      seen.add(row.id);
      items.push(row);
    }
    if (!page.hasMore) {
      if (total !== undefined && items.length !== total) return null;
      return { items, singlePage: first };
    }
    if (total !== undefined && items.length >= total) return null;
  }
}

/** Equal totals can hide a delete and insert between offset requests.
 * Only cache a multi-page result after two consecutive scans agree on
 * the ordered IDs. Use the newer rows and allow one extra scan for churn.
 */
export async function readRecordPages<T extends { id: string }>(
  fetchPage: FetchPage<T>,
): Promise<T[]> {
  let previous: string[] | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await scan(fetchPage);
    if (!result) {
      previous = undefined;
      continue;
    }
    const { items, singlePage } = result;
    if (
      singlePage ||
      (previous?.length === items.length &&
        previous.every((id, index) => items[index]?.id === id))
    )
      return items;
    previous = items.map((row) => row.id);
  }
  throw new Error("Missing or repeated catalog page, or unstable catalog");
}
