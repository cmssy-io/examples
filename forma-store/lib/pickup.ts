import { order } from "./order";

type Lines = Parameters<typeof order>[0];
type Attempt = NonNullable<Parameters<typeof order>[3]>;

export async function pickupOrder(
  scope: string,
  lines: Lines,
  email: string,
  total: number,
) {
  const storageKey = scope + ":pickup";
  const cart = JSON.stringify([
    total,
    ...lines.map((l) => l.id + ":" + l.quantity).sort(),
  ]);
  const unavailable = {
    error:
      "Checkout needs browser storage and tab locking. Please contact the store.",
  };
  if (!navigator.locks) return unavailable;
  return navigator.locks.request(
    storageKey,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return { error: "Checkout is already open in another tab." };
      let attempt: Attempt;
      try {
        const current = JSON.parse(localStorage.getItem(scope) || "{}");
        if (
          Object.values(current).filter((n) => typeof n === "number" && n > 0)
            .length !== lines.length ||
          lines.some((l) => current[l.id] !== l.quantity)
        )
          return { error: "Your bag changed. Reopen it before ordering." };
        const saved = localStorage.getItem(storageKey);
        if (saved) {
          const prior = JSON.parse(saved);
          if (
            prior.cart !== cart ||
            !prior.attempt?.session ||
            !prior.attempt?.key
          )
            return {
              error:
                "An earlier order is unresolved. Restore the original bag and retry or contact the store.",
            };
          attempt = prior.attempt;
        } else {
          const result = await order(lines, email, total);
          if (!result.prepared)
            return { error: result.error || "Cannot prepare this bag." };
          attempt = result.prepared;
          // The cart is verified but no order exists yet. Persist before the first checkout.
          localStorage.setItem(storageKey, JSON.stringify({ cart, attempt }));
        }
      } catch {
        return unavailable;
      }
      const result = await order(lines, email, total, attempt);
      if (result.number) {
        // Preserve additions made in another tab while the order was in flight.
        const latest: Record<string, number> = JSON.parse(
          localStorage.getItem(scope) || "{}",
        );
        for (const { id, quantity } of lines) {
          if (latest[id] > quantity) latest[id] -= quantity;
          else delete latest[id];
        }
        if (Object.keys(latest).length)
          localStorage.setItem(scope, JSON.stringify(latest));
        else localStorage.removeItem(scope);
        localStorage.removeItem(storageKey);
        window.dispatchEvent(new Event("forma-bag"));
      }
      return result;
    },
  );
}
