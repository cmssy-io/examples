import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError, type Api } from "../../src/api.js";
import { mirror } from "../../src/changes.js";
import { overHttp } from "../../src/cmssy.js";
import { connector } from "../../src/connector.js";
import { erp, type Command } from "../../src/erp.js";
import { totals } from "../../src/lines.js";
import { sign, verify } from "../../src/signature.js";

let dir: string;
let time: number;
const now = () => time;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "connector-unit-"));
  time = 1_000_000;
});
const command = (key: string, change: Partial<Command> = {}): Command => ({
  key,
  action: "reserve",
  orderId: "o",
  poolId: "p",
  attemptId: "a",
  epoch: 1,
  qualification: false,
  expiresAt: new Date(time + 1_000).toISOString(),
  lines: [{ itemId: "A", quantity: 1 }],
  ...change,
});
const open = () => erp(join(dir, "erp.json"), now);

describe("signature", () => {
  const body = '{"a":1}';
  const header = (secret: string, at = time) => `t=${at},v1=${sign(secret, body, at).toString("hex")}`;

  it("accepts the signed body only, within five minutes", () => {
    expect(sign("s", body, 1_000_000).toString("hex")).toBe(
      "0ed77700cece97abbd895979be2593bfef298ac548ac023aace3ee09585b5c9a",
    );
    expect(verify("s", body, header("s"), time)).toBe(true);
    expect(verify("s", `${body} `, header("s"), time)).toBe(false);
    expect(verify("other", body, header("s"), time)).toBe(false);
    expect(verify("s", body, header("s"), time + 300_000)).toBe(true);
    expect(verify("s", body, header("s"), time + 300_001)).toBe(false);
    expect(verify("s", body, undefined, time)).toBe(false);
  });
  it("accepts either secret while one is being rotated", () => {
    const both = `${header("old")},v1=${sign("new", body, time).toString("hex")}`;
    expect(["old", "new", "x"].map((secret) => verify(secret, body, both, time))).toEqual([true, true, false]);
  });
});

describe("ERP", () => {
  it("answers a repeated command from memory, also after a restart", () => {
    const first = open();
    first.count("A", 1);
    expect(first.handle(command("1"))).toBe("SUCCEEDED");
    const again = open();
    expect(again.handle(command("1"))).toBe("SUCCEEDED");
    expect(again.stock().free).toEqual({ A: 0 });
    expect(again.result("2")).toBeNull();
  });
  it("holds a whole basket or nothing", () => {
    const system = open();
    system.count("A", 1);
    const lines = [{ itemId: "A", quantity: 1 }, { itemId: "B", quantity: 1 }];
    expect(system.handle(command("1", { lines }))).toBe("REJECTED");
    expect(system.stock().free).toEqual({ A: 1 });
  });
  it("adds unequal quantities rather than counting lines", () => {
    const system = open();
    system.count("A", 2);
    expect(system.sell([{ itemId: "A", quantity: 1 }, { itemId: "A", quantity: 3 }])).toBe("REJECTED");
    expect(system.stock().free.A).toBe(2);
  });
  it("does not let a negative quantity offset a shortage", () => {
    const system = open();
    system.count("A", 1);
    const lines = [{ itemId: "A", quantity: 2 }, { itemId: "A", quantity: -3 }];
    expect(system.sell(lines)).toBe("REJECTED");
    expect(system.handle(command("1", { lines }))).toBe("REJECTED");
    expect(system.stock().free.A).toBe(1);
  });
  it("restores the actual reserved sum even if the caller edits the basket", () => {
    const system = open();
    system.count("A", 4);
    const lines = [{ itemId: "A", quantity: 1 }, { itemId: "A", quantity: 3 }];
    expect(system.handle(command("1", { lines }))).toBe("SUCCEEDED");
    lines[1]!.quantity = 1;
    time += 1_000;
    expect(system.stock().free.A).toBe(4);
  });
  const basket = (items: string) => [...items].map((itemId) => ({ itemId, quantity: 1 }));
  it.each([
    ["one unit for two lines", { A: 1 }, "AA", "REJECTED", { A: 1 }],
    ["two units for two lines", { A: 2 }, "AA", "SUCCEEDED", { A: 0 }],
    ["a mixed basket that is one unit short", { A: 1, B: 5 }, "ABA", "REJECTED", { A: 1, B: 5 }],
    ["a mixed basket short of its last item", { A: 5, B: 0 }, "AAB", "REJECTED", { A: 5, B: 0 }],
    ["a mixed basket that fits exactly", { A: 2, B: 1 }, "ABA", "SUCCEEDED", { A: 0, B: 0 }],
  ])("adds up the lines of one item: %s", (_, stock, items, result, left) => {
    for (const channel of ["marketplace", "shop"]) {
      const system = erp(join(dir, `${channel}.json`), now);
      for (const [itemId, quantity] of Object.entries(stock)) system.count(itemId, quantity);
      const lines = basket(items);
      expect(channel === "shop" ? system.handle(command("1", { lines })) : system.sell(lines), channel).toBe(result);
      expect(system.stock().free, channel).toEqual(left);
    }
  });
  it("ends a hold at its deadline and gives the units back once", () => {
    const system = open();
    system.count("A", 1);
    system.handle(command("1"));
    time += 1_000;
    expect(system.handle(command("2", { action: "commit" }))).toBe("REJECTED");
    expect(system.handle(command("3", { action: "release" }))).toBe("SUCCEEDED");
    expect(system.stock().free).toEqual({ A: 1 });
  });
  it("takes no hold that was released before it arrived", () => {
    const system = open();
    system.count("A", 1);
    expect(system.handle(command("2", { action: "release" }))).toBe("SUCCEEDED");
    expect(system.handle(command("1"))).toBe("REJECTED");
    expect(system.stock().free).toEqual({ A: 1 });
  });
  it("puts no units back on an item it does not have", () => {
    const system = open();
    expect(system.handle(command("1", { action: "restock" }))).toBe("REJECTED");
    expect(system.stock().free).toEqual({});
  });
  it("never releases sold units", () => {
    const system = open();
    system.count("A", 1);
    system.handle(command("1"));
    expect(system.handle(command("2", { action: "commit" }))).toBe("SUCCEEDED");
    expect(system.handle(command("3", { action: "release" }))).toBe("REJECTED");
    time += 5_000;
    expect(system.stock().free).toEqual({ A: 0 });
  });
});

describe("connector", () => {
  it("adds up two order lines of one item", () => {
    expect(totals([{ itemId: "A", quantity: 1 }, { itemId: "B", quantity: 2 }, { itemId: "A", quantity: 3 }])).toEqual([
      { itemId: "A", quantity: 4 },
      { itemId: "B", quantity: 2 },
    ]);
  });

  const run = async (openItems: object[] = []) => {
    const mappings = [{ itemId: "A", target: { recordId: "r", variantId: "v" } }];
    const system = open();
    system.count("A", 5);
    const reports: unknown[] = [];
    let down = false;
    const api: Api = async <T>(query: string, variables: Record<string, unknown> = {}) => {
      if (query.includes("mutation Report")) {
        if (down) throw new ApiError("lost", "NO_ANSWER");
        reports.push(variables.input);
      }
      const page = { nextCursor: null, items: [{ orderId: "o", poolId: "p", qualification: false, commands: openItems }] };
      return { order: { openExternalOperations: page } } as T;
    };
    const service = connector({
      cmssy: overHttp(api, "s"), erp: system, now, outboxPath: join(dir, "outbox.json"),
      mappings,
    });
    const port = await service.start();
    const send = async (sent: object, secret = "s") => {
      const body = JSON.stringify({ event: "inventory.command", data: { command: sent } });
      const { status } = await fetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        body,
        headers: { "x-cmssy-signature": `t=${time},v1=${sign(secret, body, time).toString("hex")}` },
      });
      await service.flush();
      return status;
    };
    return { system, mappings, reports, service, send, setDown: (value: boolean) => (down = value) };
  };
  const line = (recordId: string, variantId: string | null, itemId = "line-1") => [{ itemId, quantity: 2, recordId, variantId }];

  it("takes the mapped variant, and rejects a product it does not know", async () => {
    const s = await run();
    expect(await s.send({ ...command("1"), lines: line("r", "v") })).toBe(200);
    expect(await s.send({ ...command("2", { attemptId: "b" }), lines: line("r", null, "line-2") })).toBe(200);
    expect(s.reports).toEqual([
      { orderId: "o", poolId: "p", key: "1", result: "SUCCEEDED" },
      { orderId: "o", poolId: "p", key: "2", result: "REJECTED" },
    ]);
    expect(s.system.stock().free.A).toBe(3);
    await s.service.stop();
  });
  it("rejects a negative line before adding quantities mapped to one SKU", async () => {
    const s = await run();
    try {
      const lines = [6, -1].map((quantity, i) => ({ ...line("r", "v", "line-" + i)[0]!, quantity }));
      expect(await s.send({ ...command("1"), lines })).toBe(200);
      expect(s.system.result("1")).toBe("REJECTED");
      expect(s.system.stock().free.A).toBe(5);
    } finally {
      await s.service.stop();
    }
  });
  it("does nothing without a valid signature", async () => {
    const s = await run();
    expect(await s.send(command("1"), "wrong")).toBe(401);
    expect(s.system.result("1")).toBeNull();
    await s.service.stop();
  });
  it("keeps a lost report and sends it on the next pass", async () => {
    const s = await run();
    s.setDown(true);
    expect(await s.send(command("1"))).toBe(200);
    expect([s.reports.length, s.service.pending()]).toEqual([0, 1]);
    s.setDown(false);
    await s.service.flush();
    expect([s.reports.length, s.service.pending()]).toEqual([1, 0]);
    await s.service.stop();
  });
  const lost = (key: string, action: string, status = "UNKNOWN") => ({
    key, action, status, attemptId: "a", epoch: 1, expiresAt: null, lines: [{ itemId: "line-1", quantity: 2 }],
  });
  it("leaves a hold it has not seen to its deadline, and what was not sent to its webhook", async () => {
    const s = await run([lost("1", "RESERVE"), lost("2", "COMMIT", "PENDING"), lost("3", "RESTOCK", "PENDING"), lost("4", "COMMIT", "CONFLICT")]);
    expect(s.reports).toEqual([]);
    expect(["1", "2", "3", "4"].map((key) => s.system.result(key))).toEqual([null, null, null, null]);
    await s.service.stop();
  });
  it("carries out a commit and a return whose webhook was lost, once", async () => {
    const open: object[] = [];
    const s = await run(open);
    await s.send({ ...command("1"), lines: line("r", "v") });
    open.push(lost("2", "COMMIT"));
    await s.service.recover();
    time += 5_000;
    expect(s.system.stock().free.A).toBe(3);
    open.splice(0, 1, lost("3", "RESTOCK"));
    s.mappings.length = 0;
    await s.service.recover();
    await s.send({ ...command("3", { action: "restock" }), lines: line("r", "v") });
    expect(s.system.stock().free.A).toBe(5);
    expect(s.reports.slice(0, 3)).toEqual(["1", "2", "3"].map((key) => ({ orderId: "o", poolId: "p", key, result: "SUCCEEDED" })));
    await s.service.stop();
  });
  it("reports a hold it made again when cmssy still waits for the answer", async () => {
    const open: object[] = [];
    const s = await run(open);
    await s.send({ ...command("1"), lines: line("r", "v") });
    open.push(lost("1", "RESERVE"));
    await s.service.recover();
    const answer = { orderId: "o", poolId: "p", key: "1", result: "SUCCEEDED" };
    expect([s.reports, s.system.stock().free.A]).toEqual([[answer, answer], 3]);
    await s.service.stop();
  });
  it("stays silent about a return of a line it does not remember", async () => {
    const s = await run([lost("1", "RESTOCK")]);
    expect([s.reports, s.system.result("1")]).toEqual([[], null]);
    await s.send({ ...command("1", { action: "restock" }), lines: line("r", "v") });
    expect(s.system.stock().free.A).toBe(7);
    await s.service.stop();
  });
  it("answers a release that cmssy never got to send", async () => {
    const s = await run([lost("1", "RELEASE", "PENDING")]);
    expect(s.reports).toEqual([{ orderId: "o", poolId: "p", key: "1", result: "SUCCEEDED" }]);
    await s.service.stop();
  });
});

describe("mirror", () => {
  it("reads the cursor before the orders, and rebuilds when the cursor is gone", async () => {
    const asked: string[] = [];
    let lost = false;
    const api: Api = async <T>(query: string) => {
      const name = /(?:query) (\w+)/.exec(query)![1]!;
      asked.push(name);
      if (name === "Cursor") return { changes: { cursor: "c1" } } as T;
      if (name === "Orders") return { order: { list: { nextCursor: null, items: [{ id: "1" }] } } } as T;
      if (lost) throw new ApiError("gone", "RESYNC_REQUIRED");
      if (name === "Order") return { order: { get: null } } as T;
      return { changes: { list: { nextCursor: "c2", hasMore: false, items: [{ type: "ORDER", objectId: "1" }] } } } as T;
    };
    const copy = mirror(overHttp(api, "s"), join(dir, "mirror.json"));
    expect(await copy.catchUp()).toBe("REBUILT");
    expect(asked).toEqual(["Cursor", "Orders"]);
    expect(copy.orders()).toEqual({ "1": { id: "1" } });
    expect(await copy.catchUp()).toBe("CAUGHT_UP");
    expect([copy.orders(), copy.cursor()]).toEqual([{}, "c2"]);
    lost = true;
    expect(await copy.catchUp()).toBe("REBUILT");
    expect(copy.cursor()).toBe("c1");
  });
});
