import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHmac } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createStore } from "../src/store.js";
import { createEvidence } from "../src/evidence.js";

const SALT = "offline-test-salt-0001";
const WORKSPACE = "org/shop";
const KEY = "org/shop/seller-a/evidence/run-1";
const pseudonym = (kind, value) =>
  createHmac("sha256", SALT)
    .update(kind + ":" + value)
    .digest("hex")
    .slice(0, 16);

function sandbox(t) {
  const dir = fs.mkdtempSync(join(tmpdir(), "evidence-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = pathToFileURL(dir + "/");
  let tick = 1000;
  const open = (account = "seller-a", extra = {}) =>
    createEvidence({
      store: createStore(root),
      workspace: WORKSPACE,
      account,
      runId: "run-1",
      salt: SALT,
      now: () => tick++,
      ...extra,
    });
  const bytes = () =>
    fs
      .readdirSync(dir)
      .map((name) => fs.readFileSync(join(dir, name), "utf8"))
      .join("\n");
  return { open, bytes, store: createStore(root) };
}
const offer = (id, seller, extra = {}) => ({
  id,
  seller,
  stock: 5,
  price: "19.99",
  currency: "PLN",
  status: "ACTIVE",
  ...extra,
});
function seller(offers) {
  const live = new Map(offers.map((o) => [o.id, { ...o }]));
  const reads = [];
  const ends = [];
  return {
    live,
    scan: async () => [],
    reads,
    ends,
    read: async (id) => (reads.push(id), live.get(id)),
    end: async (id) => {
      ends.push(id);
      live.get(id).status = "ENDED";
    },
  };
}

test("snapshots keep stock and price per account and drop everything else", (t) => {
  const { open, bytes } = sandbox(t);
  const a = open("seller-a");
  const b = open("seller-b");
  a.baseline([
    offer("7001", "seller-a", {
      title: "Private listing title",
      buyer: { email: "buyer@example.test" },
    }),
  ]);
  b.baseline([offer("8001", "seller-b", { stock: 2, price: "5" })]);
  a.snapshot("before", [offer("7001", "seller-a")]);
  a.snapshot("after", [
    offer("7001", "seller-a", { stock: 4, price: "21.50" }),
    offer("7002", "seller-a", { stock: 1, marker: a.marker }),
  ]);

  const report = open("seller-a").report();
  assert.deepEqual(
    report.snapshots,
    [
      {
        phase: "baseline",
        at: 1000,
        offers: [
          {
            offer: pseudonym("offer", "7001"),
            stock: 5,
            price: "19.99",
            currency: "PLN",
            status: "ACTIVE",
            run: false,
          },
        ],
      },
      {
        phase: "before",
        at: 1002,
        offers: [
          {
            offer: pseudonym("offer", "7001"),
            stock: 5,
            price: "19.99",
            currency: "PLN",
            status: "ACTIVE",
            run: false,
          },
        ],
      },
      {
        phase: "after",
        at: 1003,
        offers: [
          {
            offer: pseudonym("offer", "7001"),
            stock: 4,
            price: "21.50",
            currency: "PLN",
            status: "ACTIVE",
            run: false,
          },
          {
            offer: pseudonym("offer", "7002"),
            stock: 1,
            price: "19.99",
            currency: "PLN",
            status: "ACTIVE",
            run: true,
          },
        ],
      },
    ],
    "A reopened recorder must return the exact allowlisted before and after rows, otherwise the QA diff of stock and price is not reproducible",
  );
  assert.deepEqual(
    open("seller-b")
      .report()
      .snapshots.map((s) => s.offers),
    [
      [
        {
          offer: pseudonym("offer", "8001"),
          stock: 2,
          price: "5",
          currency: "PLN",
          status: "ACTIVE",
          run: false,
        },
      ],
    ],
    "The second account shares the run ID, so its rows must live under its own key and never mix with the first account",
  );
  assert.equal(report.account, pseudonym("account", "seller-a"));
  assert.equal(report.workspace, pseudonym("workspace", WORKSPACE));
  const exported = JSON.stringify([report, open("seller-b").report()]);
  for (const secret of ["7001", "8001", "seller-a", "org/shop", a.marker])
    assert.equal(
      exported.includes(secret),
      false,
      `The report leaked "${secret}". Reports leave the machine, so identifiers must be pseudonyms and the marker must stay private.`,
    );
  for (const secret of ["Private listing title", "buyer@example.test", "7001"])
    assert.equal(
      bytes().includes(secret),
      false,
      `The store holds "${secret}". Snapshot fields outside the allowlist and raw IDs of offers the run does not own must never be persisted.`,
    );
});

test("a snapshot refuses a foreign seller and malformed values without storing anything", (t) => {
  const { open, store } = sandbox(t);
  const evidence = open();
  const refused = [
    [[offer("1", "seller-b")], "Foreign offer"],
    [[offer("1", "seller-a", { status: "DELETED" })], "Invalid offer snapshot"],
    [[offer("1", "seller-a", { price: 19.99 })], "Invalid offer snapshot"],
    [[offer("1", "seller-a", { stock: -1 })], "Invalid offer snapshot"],
    [[offer("1", "seller-a"), offer("1", "seller-a")], "Duplicate offer"],
  ];
  for (const [offers, message] of refused) {
    assert.throws(() => evidence.snapshot("before", offers), { message });
    assert.throws(() => evidence.baseline(offers), { message });
  }
  assert.throws(() => evidence.snapshot("during", []), {
    message: "Invalid snapshot phase",
  });
  assert.equal(
    store.get(KEY),
    undefined,
    "A rejected snapshot wrote state. An unknown status or another seller's offer must not become evidence.",
  );
});

test("operations separate real Sandbox results from injected faults", (t) => {
  const { open } = sandbox(t);
  const evidence = open();
  assert.equal(
    evidence.operation({
      id: "cmd-1",
      kind: "stock.gain",
      source: "sandbox",
      outcome: "unknown",
      offerId: "7001",
    }),
    true,
  );
  evidence.operation({
    id: "cmd-2",
    kind: "stock.gain",
    source: "injected",
    outcome: "failed",
    fault: "timeout-after-dispatch",
  });
  const replay = {
    id: "cmd-1",
    kind: "stock.gain",
    source: "sandbox",
    outcome: "ok",
    offerId: "7001",
  };
  assert.equal(evidence.operation(replay), true);
  assert.equal(
    evidence.operation(replay),
    false,
    "Replaying an identical operation must be a no-op, the runner retries after lost responses",
  );
  for (const conflict of [
    { ...replay, outcome: "failed" },
    { ...replay, offerId: "7002" },
    { ...replay, kind: "stock.loss" },
    { ...replay, source: "injected", fault: "timeout-after-dispatch" },
  ])
    assert.throws(() => evidence.operation(conflict), {
      message: "Operation ID reused with a different payload",
    });
  for (const invalid of [
    { ...replay, id: "cmd-3", fault: "timeout" },
    { ...replay, id: "cmd-3", source: "injected" },
  ])
    assert.throws(() => evidence.operation(invalid), {
      message: "Exactly the injected operations carry a fault",
    });
  assert.throws(
    () => evidence.operation({ ...replay, id: "cmd-3", source: "mock" }),
    { message: "Invalid operation" },
  );
  assert.deepEqual(
    open().report().operations,
    {
      sandbox: [
        {
          id: pseudonym("operation", "cmd-1"),
          kind: "stock.gain",
          source: "sandbox",
          offer: pseudonym("offer", "7001"),
          outcome: "ok",
          at: 1002,
        },
      ],
      injected: [
        {
          id: pseudonym("operation", "cmd-2"),
          kind: "stock.gain",
          source: "injected",
          fault: "timeout-after-dispatch",
          outcome: "failed",
          at: 1001,
        },
      ],
    },
    "An injected fault listed under sandbox would be read as a real Allegro failure, and a settled outcome must replace only an unknown one",
  );
});

test("only offers created after the baseline can join the run", (t) => {
  const { open } = sandbox(t);
  const evidence = open();
  assert.throws(() => evidence.created("7002"), {
    message: "Baseline required before creating offers",
  });
  assert.throws(
    () =>
      evidence.baseline([
        offer("7002", "seller-a", { marker: evidence.marker }),
      ]),
    { message: "Baseline already holds run offers" },
  );
  assert.equal(evidence.baseline([offer("7001", "seller-a")]), true);
  assert.throws(() => evidence.created("7001"), {
    message: "Preexisting offer cannot join the run",
  });
  assert.equal(evidence.created("7002"), true);
  assert.equal(evidence.created("7002"), false);

  const resumed = open();
  assert.equal(
    resumed.baseline([
      offer("7001", "seller-a"),
      offer("7002", "seller-a", { marker: resumed.marker }),
      offer("7003", "seller-a"),
    ]),
    false,
    "A baseline repeated after a crash must not replace the first one",
  );
  assert.equal(resumed.report().preexisting, 1);
  assert.equal(
    resumed.created("7003"),
    true,
    "The first baseline decides what preexisted. A resumed run that rewrote it would lock out its own offers or adopt older ones.",
  );
  assert.deepEqual(
    resumed.report().created.map(({ offer: id, status }) => [id, status]),
    [
      [pseudonym("offer", "7002"), "CREATED"],
      [pseudonym("offer", "7003"), "CREATED"],
    ],
  );
});

test("cleanup ends only verified run offers and reports why it refused the rest", async (t) => {
  const { open, store } = sandbox(t);
  const evidence = open();
  evidence.baseline([offer("7001", "seller-a")]);
  for (const id of ["7002", "7003", "7004", "7005", "7006", "7007", "7008"])
    evidence.created(id);
  const marker = evidence.marker;
  const other = open("seller-a", { runId: "run-2" }).marker;
  assert.notEqual(marker, other);
  const allegro = seller([
    offer("7001", "seller-a", { marker }),
    offer("7002", "seller-a", { marker }),
    offer("7003", "seller-b", { marker }),
    offer("7004", "seller-a", { marker: other }),
    offer("7005", "seller-a"),
    offer("7006", "seller-a", { marker, status: "ENDED" }),
    offer("7008", "seller-a", { marker, status: "ARCHIVED" }),
  ]);
  allegro.live.set("7007", offer("7999", "seller-a", { marker }));

  const result = await evidence.cleanup(allegro);
  assert.deepEqual(
    result,
    {
      done: false,
      rows: [
        { offerId: "7002", status: "ENDED" },
        { offerId: "7003", status: "REFUSED", reason: "FOREIGN_SELLER" },
        { offerId: "7004", status: "REFUSED", reason: "MARKER_MISMATCH" },
        { offerId: "7005", status: "REFUSED", reason: "MARKER_MISMATCH" },
        { offerId: "7006", status: "ENDED" },
        { offerId: "7007", status: "REFUSED", reason: "ID_MISMATCH" },
        { offerId: "7008", status: "REFUSED", reason: "UNKNOWN_STATUS" },
      ],
    },
    "Cleanup must end an offer only when the live seller, run marker and ID all match the ledger",
  );
  assert.deepEqual(
    allegro.ends,
    ["7002"],
    "End reached an offer that is foreign, unmarked, already ended or never registered. Offer 7001 carries the marker but preexisted, so it must stay untouched.",
  );
  assert.equal(allegro.live.get("7001").status, "ACTIVE");

  allegro.live.delete("7003");
  const state = store.get(KEY);
  state.preexisting.push(pseudonym("offer", "7004"));
  store.set(KEY, state);
  allegro.live.get("7004").marker = marker;
  const second = await open().cleanup(allegro);
  assert.deepEqual(
    second.rows.slice(1, 3),
    [
      { offerId: "7003", status: "REFUSED", reason: "MISSING" },
      { offerId: "7004", status: "REFUSED", reason: "PREEXISTING" },
    ],
    "A vanished offer is an unknown outcome, not a success, and a preexisting offer stays protected even if the ledger names it",
  );
  assert.deepEqual(allegro.ends, ["7002"]);
});

test("cleanup resumes after a crash without repeating finished work", async (t) => {
  const { open, store } = sandbox(t);
  const first = open();
  first.baseline([]);
  for (const id of ["7002", "7003", "7004"]) first.created(id);
  const marker = first.marker;
  const allegro = seller(
    ["7002", "7003", "7004"].map((id) => offer(id, "seller-a", { marker })),
  );
  const during = [];
  const failing = {
    scan: allegro.scan,
    read: allegro.read,
    end: async (id) => {
      during.push(store.get(KEY).created.find((c) => c.id === id).status);
      if (id === "7003")
        throw Object.assign(new Error("secret response body"), {
          code: "ETIMEDOUT",
        });
      if (id === "7004") return allegro.ends.push(id);
      return allegro.end(id);
    },
  };
  assert.deepEqual(await first.cleanup(failing), {
    done: false,
    rows: [
      { offerId: "7002", status: "ENDED" },
      { offerId: "7003", status: "FAILED", reason: "ETIMEDOUT" },
      { offerId: "7004", status: "ENDING" },
    ],
  });
  assert.deepEqual(
    during,
    ["ENDING", "ENDING", "ENDING"],
    "The intent must be durable before End is dispatched, otherwise a crash mid-call loses track of a half-ended offer",
  );
  assert.equal(
    JSON.stringify(store.get(KEY)).includes("secret response body"),
    false,
    "Error messages can carry response bodies, only a code may be stored",
  );

  allegro.reads.length = 0;
  allegro.ends.length = 0;
  const resumed = await open().cleanup(allegro);
  assert.deepEqual(resumed, {
    done: true,
    rows: [
      { offerId: "7002", status: "ENDED" },
      { offerId: "7003", status: "ENDED" },
      { offerId: "7004", status: "ENDED" },
    ],
  });
  assert.deepEqual(
    [allegro.reads, allegro.ends],
    [
      ["7003", "7003", "7004", "7004"],
      ["7003", "7004"],
    ],
    "A new process must continue from the stored ledger: the confirmed offer is left alone and the failed and pending ones are verified again before End",
  );
  assert.deepEqual(await open().cleanup(allegro), resumed);
  assert.deepEqual(allegro.ends, ["7003", "7004"]);
});

test("an offer that changes identity during End is not confirmed", async (t) => {
  const { open } = sandbox(t);
  const evidence = open();
  evidence.baseline([]);
  evidence.created("7002");
  const allegro = seller([
    offer("7002", "seller-a", { marker: evidence.marker }),
  ]);
  const result = await evidence.cleanup({
    scan: allegro.scan,
    read: allegro.read,
    end: async (id) => {
      await allegro.end(id);
      allegro.live.get(id).seller = "seller-b";
    },
  });
  assert.deepEqual(
    result,
    {
      done: false,
      rows: [{ offerId: "7002", status: "REFUSED", reason: "FOREIGN_SELLER" }],
    },
    "The confirming read after End must pass the same seller, marker and ID checks, a reply about another seller's offer proves nothing about ours",
  );
});

test("a run cannot reuse a key written under another binding", async (t) => {
  const { open, store } = sandbox(t);
  const evidence = open();
  evidence.baseline([]);
  evidence.created("7002");
  const intruder = open("seller-a", { salt: "another-salt-000002" });
  for (const use of [
    () => intruder.report(),
    () => intruder.created("7002"),
    () => intruder.baseline([]),
    () => intruder.snapshot("before", []),
  ])
    assert.throws(use, { message: "Evidence key belongs to another run" });
  await assert.rejects(intruder.cleanup(seller([])), {
    message: "Evidence key belongs to another run",
  });
  store.set(KEY, {});
  assert.throws(() => evidence.report(), {
    message: "Evidence key belongs to another run",
  });
  const base = { store, workspace: WORKSPACE, account: "a", runId: "r" };
  for (const [options, message] of [
    [
      { ...base, salt: "short" },
      "Evidence requires a salt of at least 16 characters",
    ],
    [{ ...base, salt: SALT, runId: "a/b" }, "Invalid run ID"],
    [
      { ...base, salt: SALT, account: "" },
      "Evidence requires a workspace and an account",
    ],
    [{ ...base, salt: SALT, store: { get() {} } }, "Evidence requires a store"],
  ])
    assert.throws(() => createEvidence(options), { message });
});

test("pending remote cleanup is only observed and opaque errors stay private", async (t) => {
  const e = sandbox(t).open();
  e.baseline([]);
  e.created("7011");
  e.created("7012");
  const writes = [];
  const outcome = await e.cleanup({
    scan: async () => [],
    read: async (id) => {
      if (id === "7012")
        throw Object.assign(Error("sensitive"), { code: "private_value" });
      return offer(id, "seller-a", { marker: e.marker, status: "ENDING" });
    },
    end: async (id) => writes.push(id),
  });
  assert.deepEqual(writes, []);
  assert.equal(outcome.done, false);
  assert.equal(JSON.stringify(e.report()).includes("private_value"), false);
});
test("an unregistered run offer after a crash requires human verification", async (t) => {
  const e = sandbox(t).open();
  await assert.rejects(e.cleanup({}), /baseline/);
  e.baseline([]);
  e.snapshot("after", [offer("7070", "seller-a", { marker: e.marker })]);
  assert.deepEqual(await e.cleanup({ scan: async () => [] }), {
    done: false,
    rows: [],
  });
});
test("a fresh seller scan catches a lost create before the first snapshot", async (t) => {
  const e = sandbox(t).open();
  e.baseline([]);
  assert.equal(
    (
      await e.cleanup({
        scan: async () => [offer("7070", "seller-a", { marker: e.marker })],
      })
    ).done,
    false,
  );
});
