import { ApiError, type Api } from "./api.js";
import { CHANGES, CURSOR, ORDER, ORDERS } from "./operations.js";
import { store } from "./store.js";

type Order = { id: string; state: string; paymentStatus: string; fulfillmentStatus: string };
type Change = { id: string; type: string; action: string; objectId: string; version: number };
type State = { cursor: string | null; orders: Record<string, Order> };

// A copy of the orders, kept without webhooks. A webhook only tells you to call
// `catchUp` sooner; losing one loses nothing.
export function mirror(api: Api, path: string) {
  const db = store<State>(path, { cursor: null, orders: {} });

  // The cursor comes first. What changes while the orders are being read is
  // then read a second time instead of being missed.
  const rebuild = async () => {
    const { changes } = await api<{ changes: { cursor: string | null } }>(CURSOR);
    if (!changes.cursor) throw new ApiError("The feed is being prepared", "NOT_READY", {}, 60);
    const orders: State["orders"] = {};
    let after: string | null = null;
    do {
      const page: { order: { list: { nextCursor: string | null; items: Order[] } } } = await api(ORDERS, { after });
      for (const order of page.order.list.items) orders[order.id] = order;
      after = page.order.list.nextCursor;
    } while (after);
    db.write((state) => Object.assign(state, { cursor: changes.cursor, orders }));
  };

  const next = async (cursor: string) => {
    const { changes } = await api<{ changes: { list: { nextCursor: string; hasMore: boolean; items: Change[] } } }>(
      CHANGES,
      { after: cursor },
    );
    const { items, nextCursor, hasMore } = changes.list;
    const ids = new Set(items.filter((c) => c.type === "ORDER").map((c) => c.objectId));
    const fresh = await Promise.all(
      [...ids].map(async (id) => [id, (await api<{ order: { get: Order | null } }>(ORDER, { id })).order.get] as const),
    );
    // The page and its cursor are saved together. After a crash the same page
    // is applied again, which changes nothing: it holds states, not differences.
    db.write((state) => {
      for (const [id, order] of fresh) {
        if (order) state.orders[id] = order;
        else delete state.orders[id];
      }
      state.cursor = nextCursor;
    });
    return hasMore;
  };

  return {
    orders: () => db.read().orders,
    cursor: () => db.read().cursor,
    async catchUp(): Promise<"CAUGHT_UP" | "REBUILT"> {
      const { cursor } = db.read();
      if (!cursor) {
        await rebuild();
        return "REBUILT";
      }
      try {
        while (await next(db.read().cursor!));
        return "CAUGHT_UP";
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== "RESYNC_REQUIRED") throw error;
        await rebuild();
        return "REBUILT";
      }
    },
  };
}
