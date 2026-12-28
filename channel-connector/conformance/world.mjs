import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmssyModel } from "./cmssy-model.mjs";

const SCOPES = [
  "listings:read",
  "listings:schema",
  "listings:commands",
  "listings:import",
  "catalog:content",
  "sales:import",
];
const LISTING_OPERATIONS = [
  "effectiveCapabilities",
  "announceCapabilities",
  "schemaRequests",
  "reportCategories",
  "reportSchema",
  "openCommands",
  "command",
  "claimCommand",
  "reportCommand",
  "observeStock",
  "submitImportPage",
];
const EFFECTS = {
  claimed: "COMMAND_CLAIMED",
  succeeded: "COMMAND_SUCCEEDED",
  rejected: "COMMAND_REJECTED",
  unknown: "COMMAND_UNKNOWN",
  sales: "SALE_STORED",
  stockDraws: "STOCK_DRAWN",
};

export class ProcessKilled extends Error {
  name = "ProcessKilled";
  constructor() {
    super("The connector process was killed");
  }
}

export const lostAnswer = () =>
  Object.assign(new Error("The answer was lost"), { code: "NETWORK_ERROR" });

export function once(handler) {
  let fired = false;
  return (...args) => {
    if (fired) return undefined;
    fired = true;
    return handler(...args);
  };
}

const id = (prefix, n) => prefix + String(n).padStart(23, "0");

export function openWorld(adapter, t) {
  const root = mkdtempSync(join(tmpdir(), "channel-conformance-"));
  let at = Date.parse("2026-03-02T09:00:00.000Z");
  const clock = () => new Date(at);
  const cmssy = createCmssyModel({ clock });
  const closing = [];
  let tenants = 0;
  t.after(() => {
    for (const close of closing) close();
    rmSync(root, { recursive: true, force: true });
  });

  function tenant({
    workspace = 1,
    account = 1,
    integration = 1,
    provider,
    registeredAs,
  } = {}) {
    const workspaceId = id("1", workspace);
    const accountId = id("2", account);
    const integrationId = id("3", integration);
    const config = adapter.readConfig({
      CMSSY_API_URL: "https://cmssy.invalid/graphql",
      CMSSY_TOKEN: `ci_${workspaceId}_${integrationId}_${"t".repeat(43)}`,
      CMSSY_ACCOUNT_ID: accountId,
    });
    const dir = join(root, "tenant-" + ++tenants);
    const market = provider ?? adapter.openProvider({ dir, scope: config.scope, clock });
    const source = market.identity();
    cmssy.operator.integration({ workspaceId, integrationId, scopes: SCOPES });
    cmssy.operator.assign({
      workspaceId,
      accountId,
      integrationId,
      marketplace: source.marketplace,
      account: registeredAs ?? source.account,
    });
    const calls = [];
    const requests = new Map();
    let release = () => {};
    closing.push(() => release());

    function start(faults = {}) {
      release();
      const journal = adapter.openJournal({ dir, scope: config.scope });
      let dead = false;
      const stop = once(() => {
        dead = true;
        journal.close();
      });
      release = stop;
      const run = {
        kill() {
          dead = true;
          throw new ProcessKilled();
        },
      };
      const alive = () => {
        if (dead) throw new ProcessKilled();
      };
      const guarded =
        (point, target, name) =>
        async (input, ...rest) => {
          alive();
          await faults[point + ":before"]?.(input, run);
          alive();
          calls.push({ point, input: structuredClone(input) });
          const result = await target[name](input, ...rest);
          await faults[point + ":after"]?.(input, run);
          return result;
        };
      const reading =
        (target, name) =>
        async (...args) => {
          alive();
          return target[name](...args);
        };
      const api = cmssy.connect({ workspaceId, integrationId });
      const connector = adapter.createConnector({
        config,
        clock,
        cmssy: {
          listings: Object.fromEntries(
            LISTING_OPERATIONS.map((name) => [
              name,
              guarded("cmssy." + name, api.listings, name),
            ]),
          ),
          sales: {
            check: guarded("cmssy.sales.check", api.sales, "check"),
            import: guarded("cmssy.sales.import", api.sales, "import"),
            result: guarded("cmssy.sales.result", api.sales, "result"),
          },
        },
        marketplace: {
          identity: () => market.identity(),
          ...Object.fromEntries(
            ["categories", "schema", "offer", "offers", "sale", "sales"].map((name) => [
              name,
              reading(market, name),
            ]),
          ),
          result: guarded("marketplace.result", market, "result"),
          async apply(key, action) {
            alive();
            await faults["marketplace.apply:before"]?.(action, run);
            alive();
            calls.push({ point: "marketplace.apply", input: { key, type: action.type } });
            requests.set(key, action.type);
            const result = await market.apply(key, action);
            await faults["marketplace.apply:after"]?.(action, run, result);
            return result;
          },
        },
        journal: {
          get: (key) => (alive(), journal.get(key)),
          put(key, entry) {
            alive();
            journal.put(key, entry);
            faults["journal.put:after"]?.(entry, run);
          },
          entries: () => (alive(), journal.entries()),
          close: stop,
        },
      });
      return Object.assign(run, {
        sync: (options) => connector.sync(options),
        observeStock: (input) => connector.observeStock(input),
        importSale: (saleId) => connector.importSale(saleId),
      });
    }

    function list({ sku, title = "Conformance mug", available = 10 }) {
      return cmssy.operator.listing({
        workspaceId,
        accountId,
        sku,
        title,
        available,
        category: adapter.category,
      });
    }
    const submit = (listingId, operation, detail = {}) =>
      cmssy.operator.submit({ workspaceId, listingId, operation, ...detail });

    async function effects() {
      const applied = {};
      for (const [key, type] of requests)
        if (await market.result(key)) applied[type] = (applied[type] ?? 0) + 1;
      const settled = {};
      for (const [name, kind] of Object.entries(EFFECTS)) {
        const count = cmssy.read.effects(workspaceId, kind).length;
        if (count) settled[name] = count;
      }
      const attempts = calls
        .filter(({ point }) => point === "marketplace.apply")
        .map(({ input }) => input.type);
      return { attempts, marketplace: applied, cmssy: settled };
    }

    async function offers() {
      const found = [];
      for (let after = null; ;) {
        const page = await market.offers({ after, limit: 100 });
        found.push(...page.items);
        if (page.next === null) return found;
        after = page.next;
      }
    }

    return {
      workspaceId,
      accountId,
      integrationId,
      provider: market,
      source: { marketplace: source.marketplace, account: source.account },
      namespace: source.namespace,
      start,
      list,
      submit,
      effects,
      offers,
      sent: (point) => calls.filter((call) => call.point === point).map((call) => call.input),
      command: (commandId) => cmssy.read.command(workspaceId, commandId),
      listing: (listingId) => cmssy.read.listing(workspaceId, listingId),
      sale: (saleId) => cmssy.read.sale(workspaceId, source, saleId),
      reassign: () => cmssy.operator.assign({ workspaceId, accountId, integrationId }),
      revoke: (scope) => cmssy.operator.revoke({ workspaceId, integrationId, scope }),
      reconcile: (commandId, applied) =>
        cmssy.operator.reconcile({ workspaceId, commandId, applied }),
    };
  }

  return {
    tenant,
    now: clock,
    advance(ms) {
      at += ms;
    },
  };
}
