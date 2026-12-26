import type { Line } from "./erp.js";

// Two lines of one basket may ask for the same item. Stock has to cover their sum.
export function totals(lines: Line[]): Line[] {
  const sums = new Map<string, number>();
  for (const { itemId, quantity } of lines) sums.set(itemId, (sums.get(itemId) ?? 0) + quantity);
  return [...sums].map(([itemId, quantity]) => ({ itemId, quantity }));
}
