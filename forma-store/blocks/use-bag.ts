import { useMemo, useSyncExternalStore, useState } from "react";
type Bag = Record<string, number>;
const key = "forma-bag-v1";
const empty = () => "{}";
function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener("forma-bag", notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener("forma-bag", notify);
  };
}
function snapshot() {
  try {
    return localStorage.getItem(key) || "{}";
  } catch {
    return "{}";
  }
}
export function useBag(ids: string) {
  const [fallback, setFallback] = useState<string>();
  const saved = useSyncExternalStore(subscribe, snapshot, empty);
  const bag = useMemo(() => {
    const items: Bag = {};
    try {
      const value = JSON.parse(fallback ?? saved);
      for (const id of ids.split(",")) {
        const n = value?.[id];
        if (Number.isInteger(n) && n > 0 && n <= 20) items[id] = n;
      }
    } catch {
      /* Ignore invalid entries. */
    }
    return items;
  }, [ids, saved, fallback]);
  function update(next: Bag | ((previous: Bag) => Bag)) {
    const value = JSON.stringify(typeof next === "function" ? next(bag) : next);
    try {
      localStorage.setItem(key, value);
      setFallback(undefined);
      window.dispatchEvent(new Event("forma-bag"));
    } catch {
      setFallback(value);
    }
  }
  return [bag, update] as const;
}
