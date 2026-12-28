import { createHmac } from "node:crypto";
import { required } from "./sale.js";

const PHASES = ["before", "after"];
const SOURCES = ["sandbox", "injected"];
const OUTCOMES = ["ok", "failed", "unknown"];
const STATUSES = ["ACTIVE", "ACTIVATING", "ENDED", "ENDING", "INACTIVE"];
const TOKEN = /^[A-Za-z0-9_.:-]{1,64}$/;
const token = (value) => typeof value === "string" && TOKEN.test(value);

export function createEvidence(options) {
  const { store, workspace, account, runId, salt, now = Date.now } = options;
  required(
    typeof store?.get === "function" && typeof store.set === "function",
    "Evidence requires a store",
  );
  required(
    typeof workspace === "string" && workspace && token(account),
    "Evidence requires a workspace and an account",
  );
  required(token(runId), "Invalid run ID");
  required(
    typeof salt === "string" && salt.length >= 16,
    "Evidence requires a salt of at least 16 characters",
  );
  const key = `${workspace}/${account}/evidence/${runId}`;
  const mask = (kind, value) =>
    createHmac("sha256", salt)
      .update(kind + ":" + value)
      .digest("hex")
      .slice(0, 16);
  const marker =
    "qa-" + mask("marker", JSON.stringify([workspace, account, runId]));

  function load() {
    const state = store.get(key) ?? {
      marker,
      preexisting: null,
      snapshots: [],
      operations: [],
      created: [],
    };
    required(state.marker === marker, "Evidence key belongs to another run");
    return state;
  }
  function views(offers) {
    required(Array.isArray(offers), "Expected an array of offers");
    required(
      new Set(offers.map((o) => o?.id)).size === offers.length,
      "Duplicate offer",
    );
    return offers.map((o) => {
      required(token(o?.id), "Invalid offer");
      required(o.seller === account, "Foreign offer");
      required(
        Number.isSafeInteger(o.stock) &&
          o.stock >= 0 &&
          typeof o.price === "string" &&
          /^\d+(\.\d{1,2})?$/.test(o.price) &&
          typeof o.currency === "string" &&
          /^[A-Z]{3}$/.test(o.currency) &&
          STATUSES.includes(o.status),
        "Invalid offer snapshot",
      );
      return {
        offer: mask("offer", o.id),
        stock: o.stock,
        price: o.price,
        currency: o.currency,
        status: o.status,
        run: o.marker === marker,
      };
    });
  }
  function refusal(state, id, live) {
    if (!live) return "MISSING";
    if (live.id !== id) return "ID_MISMATCH";
    if (live.seller !== account) return "FOREIGN_SELLER";
    if (live.marker !== marker) return "MARKER_MISMATCH";
    if (state.preexisting?.includes(mask("offer", id))) return "PREEXISTING";
    if (!STATUSES.includes(live.status)) return "UNKNOWN_STATUS";
  }
  function mark(id, status, reason) {
    const state = load();
    const entry = state.created.find((c) => c.id === id);
    entry.status = status;
    entry.reason = reason;
    entry.at = now();
    store.set(key, state);
  }

  return {
    marker,
    baseline(offers) {
      const state = load();
      if (state.preexisting) return false;
      const rows = views(offers);
      required(!rows.some((r) => r.run), "Baseline already holds run offers");
      state.preexisting = rows.map((r) => r.offer);
      state.snapshots.push({ phase: "baseline", at: now(), offers: rows });
      store.set(key, state);
      return true;
    },
    snapshot(phase, offers) {
      required(PHASES.includes(phase), "Invalid snapshot phase");
      const state = load();
      state.snapshots.push({ phase, at: now(), offers: views(offers) });
      store.set(key, state);
    },
    operation({ id, kind, source, outcome, offerId, fault }) {
      required(
        token(id) &&
          token(kind) &&
          SOURCES.includes(source) &&
          OUTCOMES.includes(outcome) &&
          (offerId === undefined || token(offerId)),
        "Invalid operation",
      );
      required(
        source === "injected" ? token(fault) : fault === undefined,
        "Exactly the injected operations carry a fault",
      );
      const row = {
        id: mask("operation", id),
        kind,
        source,
        ...(offerId && { offer: mask("offer", offerId) }),
        ...(fault && { fault }),
      };
      const state = load();
      const prior = state.operations.find((o) => o.id === row.id);
      if (!prior) state.operations.push({ ...row, outcome, at: now() });
      else {
        required(
          JSON.stringify({ ...prior, outcome: undefined, at: undefined }) ===
            JSON.stringify(row) && [outcome, "unknown"].includes(prior.outcome),
          "Operation ID reused with a different payload",
        );
        if (prior.outcome === outcome) return false;
        prior.outcome = outcome;
        prior.at = now();
      }
      store.set(key, state);
      return true;
    },
    created(offerId) {
      required(token(offerId), "Invalid offer");
      const state = load();
      required(state.preexisting, "Baseline required before creating offers");
      required(
        !state.preexisting.includes(mask("offer", offerId)),
        "Preexisting offer cannot join the run",
      );
      if (state.created.some((c) => c.id === offerId)) return false;
      state.created.push({ id: offerId, status: "CREATED", at: now() });
      store.set(key, state);
      return true;
    },
    async cleanup({ read, end, scan }) {
      required(
        Array.isArray(load().preexisting),
        "Cleanup requires a baseline",
      );
      required(
        typeof scan === "function",
        "Cleanup requires a complete seller scan",
      );
      const latest = views(await scan());
      for (const { id, status } of load().created) {
        if (status === "ENDED") continue;
        try {
          let live = await read(id);
          let reason = refusal(load(), id, live);
          if (!reason && live.status !== "ENDED" && live.status !== "ENDING") {
            if (load().created.find((c) => c.id === id).status !== status)
              continue;
            mark(id, "ENDING");
            await end(id);
            live = await read(id);
            reason = refusal(load(), id, live);
          }
          if (reason) mark(id, "REFUSED", reason);
          else mark(id, live.status === "ENDED" ? "ENDED" : "ENDING");
        } catch (error) {
          mark(
            id,
            "FAILED",
            ["ETIMEDOUT", "ECONNRESET"].includes(error?.code)
              ? error.code
              : "ERROR",
          );
        }
      }
      const rows = load().created.map(({ id, status, reason }) => ({
        offerId: id,
        status,
        ...(reason && { reason }),
      }));
      const { snapshots } = load();
      const tracked = new Set(rows.map((r) => mask("offer", r.offerId)));
      const orphan =
        load().operations.some(
          (o) => o.outcome === "unknown" && o.source === "sandbox",
        ) ||
        [...snapshots, { offers: latest }].some((s) =>
          s.offers.some(
            (o) => o.run && o.status !== "ENDED" && !tracked.has(o.offer),
          ),
        );
      return { done: !orphan && rows.every((r) => r.status === "ENDED"), rows };
    },
    report() {
      const { preexisting, snapshots, operations, created } = load();
      return {
        runId,
        workspace: mask("workspace", workspace),
        account: mask("account", account),
        preexisting: preexisting?.length ?? null,
        snapshots,
        operations: Object.fromEntries(
          SOURCES.map((s) => [s, operations.filter((o) => o.source === s)]),
        ),
        created: created.map(({ id, status, reason, at }) => ({
          offer: mask("offer", id),
          status,
          ...(reason && { reason }),
          at,
        })),
      };
    },
  };
}
