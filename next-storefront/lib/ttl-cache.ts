interface Entry<T> {
  expiresAt: number | null;
  value: Promise<T>;
}

const MAX_ENTRIES = 200;

export function ttlCache<T>(
  ttlMs: number,
  deadline?: (value: T) => number | null,
) {
  const entries = new Map<string, Entry<T>>();
  const fresh = (entry: Entry<T>, now: number) =>
    entry.expiresAt === null || now < entry.expiresAt;

  function prune(now: number) {
    for (const [key, entry] of entries) {
      if (!fresh(entry, now)) entries.delete(key);
    }
    for (const key of entries.keys()) {
      if (entries.size < MAX_ENTRIES) break;
      entries.delete(key);
    }
  }

  return (key: string, build: () => Promise<T>): Promise<T> => {
    const now = Date.now();
    const hit = entries.get(key);
    if (hit && fresh(hit, now)) return hit.value;
    prune(now);
    const value: Promise<T> = build()
      .then((result) => {
        const current = entries.get(key);
        if (current?.value === value) {
          current.expiresAt = Math.min(
            Date.now() + ttlMs,
            deadline?.(result) ?? Infinity,
          );
        }
        return result;
      })
      .catch((error: unknown) => {
        if (entries.get(key)?.value === value) entries.delete(key);
        throw error;
      });
    entries.set(key, { expiresAt: null, value });
    return value;
  };
}
