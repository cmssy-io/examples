# Test listings on Allegro Sandbox

The opt-in adapter uses the [channel engine](../channel-connector/README.md). It supports one fixture product, fixed shipping and location, PLN, title updates, price, quantity and ending an offer. Use an isolated workspace with the listing API enabled and a dedicated Sandbox seller. Sync replaces the full category snapshot and capability declaration. Never point it at a shop. The demo CLI in the sibling directory still uses its fake marketplace.

1. Complete [Device Flow](README.md) with offer write access. Stop other workers using this seller and the old stock writer. Install the pinned SDK in the **channel-connector** directory as described in its README.
2. Assign one integration to the sales account for `allegro` and the numeric seller ID as a string. Use namespace `offers`. Grant the listing and sales scopes in the channel README and listing read access. Set `CMSSY_API_URL`, `CMSSY_TOKEN`, `CMSSY_ACCOUNT_ID`, `ALLEGRO_SELLER_ID`, the Device Flow credentials and verified VAT settings. A local GraphQL endpoint works. Public API availability is a separate check.
3. Copy the shape of `profile()` in [the adapter tests](test/adapter.test.js) into a private `.state/profile.json`. Replace the fixture IDs and offer template with your own Sandbox product, category, parameters, shipping rates, producer details where required and location. Match the schema version. Use a unique title prefix and an explicit initial quantity safe for this isolated test. Each imported offer needs its ID and exact `external.id` marker. The SKU identifies the product across offers. The adapter generates a separate marker per publication. Keep the journal and profile together across restarts. The journal pins the seller, product and SKU and allows up to 50 distinct create keys, including unresolved attempts.

Save this as a local module beside this guide. Run with Node 22.12+ from this directory using your private environment. It checks access without sending listing commands.

```js
import { readFileSync } from "node:fs";
import { seller } from "./src/api.js";
import { createStore } from "./src/store.js";
import { createAllegroMarketplace } from "./src/channel.js";
import { createConnector, connectCmssy, openJournal, readConfig } from "../channel-connector/src/index.mjs";

const config = readConfig(process.env);
const cmssy = await connectCmssy(config);
const store = createStore(new URL("./.state/", import.meta.url));
const { request } = seller(process.env, store);
const profile = JSON.parse(readFileSync(".state/profile.json", "utf8"));
const journal = openJournal({ dir: ".state/" + config.scope, scope: config.scope });
try {
  const marketplace = createAllegroMarketplace({
    request, journal, profile, environment: "sandbox",
    workspaceId: config.workspaceId, accountId: config.accountId,
    sellerId: process.env.ALLEGRO_SELLER_ID, taxSettings: process.env,
    async sales() {
      const { status, data } = await request("GET", "/order/checkout-forms?limit=100", undefined, { sellerId: process.env.ALLEGRO_SELLER_ID });
      if (status !== 200 || !Array.isArray(data?.checkoutForms) ||
          data.checkoutForms.length !== data.totalCount)
        throw new Error("Missing or incomplete seller history");
      return data.checkoutForms.flatMap(form =>
        form.lineItems.map(line => ({ id: form.id, offerId: line.offer.id })));
    },
  });
  const engine = createConnector({ config, cmssy, marketplace, journal });
  await engine.verifyAccount();
  await marketplace.offers();
  console.log((await engine.doctor()).checks.map(({ name, status }) => [name, status]));
  // Put the individual test steps below here, inside this try block.
} finally {
  journal.close();
}
```

See the [verified run and its limits](SANDBOX.md).

Use a Cmssy API that accepts `offerCreatedAt` on `listing.reportCommand` (CMS-2758). With @cmssy/core 20.11 the connector sends that mutation through `execute`. It only sends the time from the verified offer. Old journal reports retain their original fields.

## Exercise one offer pair

- Call `await engine.sync()` to announce the profile and process approved commands. In Cmssy start an import. Pass the operator's session with `id`, `accountId` and `candidateId` to `await engine.importOffers({ session, pass: 1 })`. Repeat for pass 2. Verify and bind A. Publish a priced B for the same SKU. Call sync after each command and check both offer IDs and prices.
- Buy B in Sandbox. Run `await engine.importSale(checkoutId)` twice for the same ready checkout. Check one order, all lines MATCHED and one stock debit. A delayed sale can still reference an ended offer. Keep its original link. Use a separate cancellation operation for that order. Never import a cancelled form as a new sale.
- For SHARED stock, call `await engine.observeStock({ listingId, externalOfferId })` per offer before approving a quantity command. Do not filter the seller history to one offer. This small example refuses incomplete pagination. A missing or unmatched sale can block reconciliation. Increases are disabled unless you supply an `allowIncrease` callback with independent evidence for the exact offer and quantity change. Sandbox has no atomic stock comparison. A sale can race the final write.
- A price command carries the price Cmssy last read (`price.observed`, or `null` for the first explicit update). The adapter reads the offer before the PATCH. A price already at the target sends no PATCH and succeeds from the read. A different live PLN amount or a non-PLN observation is rejected as `PRICE_CONFLICT` (`REJECTED` in Cmssy) with nothing written. Read the offer, decide which price is right and approve a new command. The GET and the PATCH are two calls, so an edit between them is still overwritten. Prices are written only on an approved command.
- End only these disposable offers. For a lost response keep the same journal. The adapter searches by marker after a lost create. Run non-overlapping syncs every 10-15 seconds. After a validated 202 the command can stay APPLYING. Sync follows the saved operation after Retry-After and verifies the offer. Keep the same journal across restarts. An ambiguous write or a wait beyond the lease margin can leave UNKNOWN. After the wait, call `await marketplace.result([config.workspaceId, config.accountId, "command", commandId].join("/"))`. This only reads Allegro. Verify the operation, offer and effective event time before the operator reconciles in Cmssy. Then run `await engine.refreshDecision(commandId)`. Never repeat the write to clear a warning.

The standalone order CLI can alternatively use `CMSSY_CHANNEL_LINKS` and `CMSSY_CHANNEL_NAMESPACE=offers` for attribution. Do not run two import or stock writers. Neither example enables a production Allegro endpoint.
