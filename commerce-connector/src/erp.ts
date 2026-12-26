import { totals } from "./lines.js";
import { store } from "./store.js";

export type Result = "SUCCEEDED" | "REJECTED";
export type Line = { itemId: string; quantity: number };
export type Command = {
  key: string;
  action: "reserve" | "commit" | "release" | "restock";
  orderId: string;
  poolId: string;
  attemptId: string;
  epoch: number;
  qualification: boolean;
  expiresAt: string | null;
  lines: Line[];
};
type Hold = { lines: Line[]; until: number; state: "held" | "sold" | "free" };
type State = {
  free: Record<string, number>;
  revision: number;
  holds: Record<string, Hold>;
  results: Record<string, Result>;
};

export type Erp = ReturnType<typeof erp>;

// A neutral ERP. Every sales channel takes its units here, so the last one can
// be sold only once.
export function erp(path: string, now: () => number = Date.now) {
  const db = store<State>(path, { free: {}, revision: 0, holds: {}, results: {} });

  const move = (state: State, lines: Line[], sign: 1 | -1) => {
    for (const { itemId, quantity } of lines)
      state.free[itemId] = (state.free[itemId] ?? 0) + sign * quantity;
    state.revision += 1;
  };
  const expire = (state: State) => {
    for (const hold of Object.values(state.holds))
      if (hold.state === "held" && hold.until <= now()) {
        hold.state = "free";
        move(state, hold.lines, 1);
      }
  };
  const valid = (lines: Line[]) => lines.every(({ quantity }) => Number.isSafeInteger(quantity) && quantity > 0);
  // Keep the original quantities through mapping. Adding them first can hide a negative line.
  const available = (state: State, lines: Line[]) => {
    if (!valid(lines)) return null;
    const basket = totals(lines);
    return basket.every(({ itemId, quantity }) => (state.free[itemId] ?? 0) >= quantity) ? basket : null;
  };

  const decide = (state: State, command: Command): Result => {
    const hold = state.holds[command.attemptId];
    switch (command.action) {
      case "reserve": {
        // Webhooks can change places: a hold that was already released is over.
        const lines = available(state, command.lines);
        if (hold || !lines) return "REJECTED";
        move(state, lines, -1);
        state.holds[command.attemptId] = {
          lines,
          until: Date.parse(command.expiresAt!),
          state: "held",
        };
        return "SUCCEEDED";
      }
      case "commit":
        if (hold?.state !== "held") return "REJECTED";
        hold.state = "sold";
        return "SUCCEEDED";
      case "release":
        if (hold?.state === "sold") return "REJECTED";
        if (hold?.state === "held") {
          hold.state = "free";
          move(state, hold.lines, 1);
        }
        state.holds[command.attemptId] ??= { lines: [], until: 0, state: "free" };
        return "SUCCEEDED";
      case "restock":
        if (!valid(command.lines) || command.lines.some(({ itemId }) => !(itemId in state.free))) return "REJECTED";
        move(state, totals(command.lines), 1);
        return "SUCCEEDED";
    }
  };

  return {
    // The effect and the result are one write, so a repeated key can never act
    // twice, also after a crash.
    handle(command: Command): Result {
      const known = db.read().results[command.key];
      if (known) return known;
      db.write((state) => {
        expire(state);
        state.results[command.key] = decide(state, command);
      });
      return db.read().results[command.key]!;
    },
    // null: this system has never seen the command.
    result: (key: string): Result | null => db.read().results[key] ?? null,
    // Another channel, for example a marketplace, sells from the same shelf.
    sell(lines: Line[]): Result {
      let result: Result = "REJECTED";
      db.write((state) => {
        expire(state);
        const basket = available(state, lines);
        if (!basket) return;
        move(state, basket, -1);
        result = "SUCCEEDED";
      });
      return result;
    },
    count: (itemId: string, quantity: number) =>
      db.write((state) => {
        expire(state);
        state.free[itemId] = quantity;
        state.revision += 1;
      }),
    // Every reading gets its own number, also when nothing changed: the same
    // number with a later time would be another statement under a used name.
    stock() {
      db.write((state) => {
        expire(state);
        state.revision += 1;
      });
      const { free, revision } = db.read();
      return { free, revision };
    },
  };
}
