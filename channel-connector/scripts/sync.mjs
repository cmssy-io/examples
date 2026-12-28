import { run } from "./runtime.mjs";

const [action = "scan", first, second] = process.argv.slice(2);
const actions = {
  scan: (connector) => connector.sync(),
  observe: (connector) =>
    connector.observeStock({ listingId: first, externalOfferId: second }),
  import: (connector) =>
    connector.importOffers({ session: JSON.parse(first), pass: Number(second) }),
  sale: (connector) => connector.importSale(first),
};

if (!Object.hasOwn(actions, action)) {
  console.error("Usage: sync [observe LISTING_ID OFFER_ID | import SESSION_JSON PASS | sale SALE_ID]");
  process.exitCode = 1;
} else
  await run(process.env, {}, async (connector) =>
    console.log(JSON.stringify(await actions[action](connector), null, 2)),
  );
