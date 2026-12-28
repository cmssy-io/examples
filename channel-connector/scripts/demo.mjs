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

const workspaceId = "a".repeat(24);
const accountId = "b".repeat(24);
const config = {
  integrationId: "c".repeat(24),
  workspaceId,
  accountId,
  token: "offline",
  scope: scopeOf("offline", workspaceId, accountId),
};
const dir = fs.mkdtempSync(join(os.tmpdir(), "cmssy-channel-demo-"));
const clock = tickingClock();
const crash = { armed: false, stopped: false };
const faults = (point) => {
  if (point === "marketplace.apply:after" && crash.armed) crash.stopped = true;
  if (crash.stopped) throw new Error("process stopped after the marketplace write");
};
const cmssy = createFakeCmssy({ workspaceId, accountId, clock });
const { operator } = cmssy;
const PLN = (amountMinor) => ({ amountMinor, currency: "PLN" });
const mug = {
  sku: "MUG-1",
  categoryId: "mugs",
  values: [{ fieldId: "material", source: "SET", unit: null, type: "ENUM", values: ["ceramic"] }],
};
const say = (label, text) => console.log(label.padEnd(14) + text);

function start() {
  const journal = openJournal({ dir, scope: config.scope });
  const marketplace = openMarketplace({ dir, scope: config.scope, clock, faults });
  return {
    journal,
    marketplace,
    connector: createConnector({ cmssy, marketplace, journal, config, clock, faults }),
  };
}
async function command(listingId, operation) {
  const { commandId } = operator.queue(listingId, operation, operation + clock().getTime());
  const { commands } = await run.connector.sync();
  const done = commands.find((c) => c.commandId === commandId);
  return `${done.state} ${done.outcome ?? done.reason}`;
}

let run = start();
try {
  const first = await run.connector.sync();
  say("capabilities", `announced ${first.announced}, categories ${first.categories}`);
  operator.requestSchema("mugs");
  say("schema", `${(await run.connector.sync()).schemas} reported`);

  const a = operator.createListing({ ...mug, title: "Blue mug", price: PLN(4900) });
  say("publish", await command(a, "PUBLISH"));
  const offerA = operator.listing(a).bindings[0].externalOfferId;
  say("price", `${(await run.marketplace.offer(offerA)).price.amountMinor} read back`);

  operator.setOnHand("MUG-1", 12);
  await run.connector.observeStock({ listingId: a, externalOfferId: offerA });
  say("stock", await command(a, "UPDATE_STOCK"));
  say("stock", `${operator.listing(a).stock.observedQuantity} read back`);

  operator.edit(a, { title: "Blue mug 300 ml", price: PLN(5200) });
  say("content", await command(a, "UPDATE_CONTENT"));
  say("price", await command(a, "UPDATE_PRICE"));

  const sale = run.marketplace.buy(offerA, 2);
  say("sale", `${sale.id}: 2 sold on ${offerA}`);
  say("end", await command(a, "END"));

  const b = operator.createListing({ ...mug, title: "Blue mug, new", price: PLN(5200) });
  operator.queue(b, "PUBLISH", "publish-b");
  crash.armed = true;
  await run.connector.sync().catch((error) => say("crash", error.message));
  run.journal.close();
  Object.assign(crash, { armed: false, stopped: false });
  run = start();
  const recovered = (await run.connector.sync()).commands[0];
  const offerB = operator.listing(b).bindings[0].externalOfferId;
  say("restart", `${recovered.state} ${recovered.outcome}, ${offerB} created once`);

  run.marketplace.seed({ ...mug, sku: "LEGACY-1", title: "Old mug", price: PLN(3000) });
  const session = { id: operator.startImport(), accountId, candidateId: config.integrationId };
  const pass1 = await run.connector.importOffers({ session, pass: 1 });
  operator.freezeImport(session.id);
  await run.connector.importOffers({ session, pass: 2 });
  say("import", `${pass1.offers} offers, ${operator.importSession(session.id).phase}`);

  const imported = await run.connector.importSale(sale.id);
  const again = await run.connector.importSale(sale.id);
  say(
    "history",
    `${sale.id} ${imported.offers[0]} to the ended ${offerA}, not ${offerB} with the same SKU`,
  );
  say("orders", `${imported.orderId === again.orderId ? 1 : 2} for 2 imports`);
  say("cmssy stock", `12 -> ${operator.onHand("MUG-1")}`);
} finally {
  run.journal.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
