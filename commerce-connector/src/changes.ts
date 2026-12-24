import { ApiError, errorCode } from "./api.js";
import type { Cmssy, Order } from "./cmssy.js";
import { store } from "./store.js";

type State = { cursor: string | null; orders: Record<string, Order> };

// A copy of the orders, kept without webhooks. A webhook only tells you to call
// `catchUp` sooner; losing one loses nothing.
export function mirror(cmssy: Pick<Cmssy, "cursor" | "changes" | "orders" | "order">, path: string) {
  const db = store<State>(path, { cursor: null, orders: {} });

  // The cursor comes first. What changes while the orders are being read is
  // then read a second time instead of being missed.
  const rebuild = async () => {
    const cursor = await cmssy.cursor();
    if (!cursor) throw new ApiError("The feed is being prepared", "NOT_READY", {}, 60);
    const orders: State["orders"] = {};
    let after: string | null = null;
    do {
      const { items, nextCursor }: { items: Order[]; nextCursor: string | null } = await cmssy.orders(after);
      for (const order of items) orders[order.id] = order;
      after = nextCursor;
    } while (after);
    db.write((state) => Object.assign(state, { cursor, orders }));
  };

  const next = async (cursor: string) => {
    const { items, nextCursor, hasMore } = await cmssy.changes(cursor);
    const ids = new Set(items.filter((c) => c.type === "ORDER").map((c) => c.objectId));
    const fresh = await Promise.all(
      [...ids].map(async (id) => [id, await cmssy.order(id)] as const),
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
        if (errorCode(error) !== "RESYNC_REQUIRED") throw error;
        await rebuild();
        return "REBUILT";
      }
    },
  };
}
