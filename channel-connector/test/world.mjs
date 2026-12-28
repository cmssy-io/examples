import fs from "node:fs";
import os from "node:os";
import { join } from "node:path";
import {
  createConnector,
  createFakeCmssy,
  openJournal,
  openMarketplace,
  scopeOf,
  tickingClock,
} from "../src/index.mjs";

export const WORKSPACE = "a".repeat(24);
export const ACCOUNT = "b".repeat(24);
export const TOKEN = `ci_${WORKSPACE}_${"c".repeat(24)}_${"s".repeat(43)}`;
export const PLN = (amountMinor) => ({ amountMinor, currency: "PLN" });
export const MUG = {
  sku: "MUG-1",
  title: "Blue mug",
  categoryId: "mugs",
  values: [{ fieldId: "material", source: "SET", unit: null, type: "ENUM", values: ["ceramic"] }],
};

export function createWorld(t, { accountId = ACCOUNT } = {}) {
  const dir = fs.mkdtempSync(join(os.tmpdir(), "channel-connector-"));
  const clock = tickingClock();
  const config = {
  integrationId: "c".repeat(24),
    workspaceId: WORKSPACE,
    accountId,
    token: TOKEN,
    scope: scopeOf("offline", WORKSPACE, accountId),
  };
  const hooks = [];
  const faults = async (point, detail) => {
    for (const hook of [...hooks]) await hook(point, detail);
  };
  const cmssy = createFakeCmssy({ workspaceId: WORKSPACE, accountId: ACCOUNT, clock, faults });
  const world = { dir, clock, config, cmssy, operator: cmssy.operator };

  world.start = () => {
    world.journal?.close();
    world.journal = openJournal({ dir, scope: config.scope });
    world.marketplace = openMarketplace({ dir, scope: config.scope, clock, faults });
    world.connector = createConnector({
      cmssy,
      marketplace: world.marketplace,
      journal: world.journal,
      config,
      clock,
      faults,
    });
  };
  world.failOnce = (point, error = new Error("connection reset")) => {
    const hook = (at) => {
      if (at !== point) return;
      hooks.splice(hooks.indexOf(hook), 1);
      throw error;
    };
    hooks.push(hook);
  };
  world.stopAt = (point) => {
    let stopped = false;
    hooks.push((at) => {
      if (at === point) stopped = true;
      if (stopped) throw new Error("process stopped at " + point);
    });
  };
  world.restart = () => {
    hooks.length = 0;
    world.start();
  };
  world.ready = async () => {
    await world.connector.sync();
    world.operator.requestSchema("mugs");
    await world.connector.sync();
  };
  world.published = async (listing = { ...MUG, price: PLN(4900) }) => {
    const listingId = world.operator.createListing(listing);
    world.operator.queue(listingId, "PUBLISH", "publish-" + listingId);
    await world.connector.sync();
    return { listingId, offerId: world.operator.listing(listingId).bindings[0].externalOfferId };
  };
  world.entry = (commandId) =>
    world.journal.get([WORKSPACE, accountId, "command", commandId].join("/"));

  t.after(() => {
    world.journal?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  world.start();
  return world;
}
