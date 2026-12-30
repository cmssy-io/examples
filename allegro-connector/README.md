# Allegro Sandbox connector for Cmssy

> **Guide snapshot** - This directory preserves the runnable example from [0fd877d](https://github.com/cmssy-io/examples/tree/0fd877d37a1451a22a0ce1538a4ee6d4d9b4bf5d/allegro-connector). The original clone, demo and test commands still work. Use [cmssy-io/connectors](https://github.com/cmssy-io/connectors/tree/main/allegro-connector) for new installations and fixes. [Move an existing installation](https://github.com/cmssy-io/connectors/blob/main/allegro-connector/README.md#moving-an-existing-installation) with its private state. Stop the old worker first.

One seller, one isolated test workspace in your Cmssy account, PLN and simple SKUs with stock managed by Cmssy. The connector runs as a standalone Node.js process. Allegro is pinned to Sandbox. Cmssy writes are real and disabled by default. No npm package or runtime dependencies are required.

For the separate listing workflow, see [Test listings on Allegro Sandbox](CHANNEL.md). It uses the sibling channel engine and requires its SDK setup.

## Try it offline

From a checkout of [cmssy-io/examples](https://github.com/cmssy-io/examples), with Node.js 22.12+:

```sh
cd allegro-connector
npm run demo
npm test
```

The demo runs the same event handler and sale mapper as the CLI. In-memory adapters simulate Allegro and Cmssy, including deduplication by the receiving store. Two events describe one purchase. The report counts processed events. A pending refund does not add stock.

```text
Offline | 2 events | 1 order | 1 payment | stock 10 -> 9
ORDERS SUCCESS 2
REFUNDS PENDING 1
```

## Connect your own workspace

In [Cmssy](https://www.cmssy.io/dashboard), create a **new, empty workspace** as owner or admin. You need commerce access, permission to edit models and manage orders and integrations, and separate buyer and seller accounts in [Allegro Sandbox](https://apps.developer.allegro.pl.allegrosandbox.pl/). Use disposable offers and orders only. No internal access is required. The connector talks directly to https://api.cmssy.io/graphql. Avoid existing shops, webhooks and fulfillment automations. Imports may count against your organization’s order allowance.

1. Register a Device Flow app as the seller. Grant read access for profile, orders, payments, returns and offers. Offer writes are required for stock changes, including automatic restoration after cancellation. See the [OAuth guide](https://developer.allegro.pl/tutorials/uwierzytelnianie-i-autoryzacja-zlq9e75GdIR).
2. Copy `.env.example` to `.env` in this directory. Set ALLEGRO_CLIENT_ID and ALLEGRO_CLIENT_SECRET. Run `npm start -- login`, approve in the seller account and save the printed seller ID as ALLEGRO_SELLER_ID. Run `npm start -- whoami` to verify it. Treat the login URL as sensitive.
3. In Settings → Workspace copy the 24-character Workspace ID. In Settings → Region and taxes set PLN and gross prices before adding any products. In Commerce → Channels create a channel with key `allegro-qa`. In Settings → Headless → Integrations add and enable a connection. Grant the integration **and its key** `sales:import`, `sales:payments`, `orders:read`, `orders:cancel`, `inventory:read`, `products:read` and `sync:report` for the full exercise. Under Marketplace accounts, link `allegro`, the seller ID, channel and integration.
4. Set CMSSY_TOKEN to the integration key (`ci_`), CMSSY_WORKSPACE_ID to the workspace ID and CMSSY_SYNC_REPORTS to on. Never paste secrets into a chat, a Git commit or the browser console. Use a separate checkout per seller and test workspace. Protect .env and .state. The connector checks the key against the ID locally, then sends X-Workspace-Id on every Cmssy request. Old CMSSY_WORKSPACE slugs are ignored. Start from a clean checkout when upgrading.
5. In Commerce → Products select Create Products model if the catalog is empty. Reload after creation if needed. Create and publish QA Mug with SKU QA-MUG, price 12.30 and inventory 10. Use the same external ID for one Sandbox offer. Create the workspace before making a purchase. Buy one mug with free shipping, then simulate online payment. Set SHIPPING_VAT for paid shipping and FALLBACK_VAT only when the missing line rates are known. Supply percentages like 23. Never guess a rate.

### One order

```sh
npm start -- list
# Replace FORM_ID with a READY_FOR_PROCESSING checkout form ID.
npm start -- check FORM_ID
```

Only after you see READY and imported=false for a new purchase, edit `.env` and set `CMSSY_ALLOW_WRITES=on`. The ID guard cannot protect you if you supply both the ID and key of the wrong shop. Confirm the selected workspace again.

```sh
npm start -- import FORM_ID
npm start -- import FORM_ID
# LINE_ID is lines[].lineId from the receipt.
npm start -- stock FORM_ID LINE_ID
npm start -- refunds FORM_ID
npm start -- returns FORM_ID
```

Expect READY on a new mapped form, then IMPORTED with the same orderId twice, blocked=false and nine available. Check the payment independently. The connector records a verified online payment with a stable reference. Cash on delivery stays unpaid. Stop on NEEDS_MAPPING, MANUAL_REVIEW or a blocked order. Resolve the cause before shipping.

### Continuous operation

`npm start -- sync` processes one page of up to 100 events and checks refunds when due. It can write orders, payments, cancellations, stock changes and reports. The first run starts at the oldest available events. Use an empty test account. `npm start -- watch` repeats until Ctrl+C. Never run two writers. If a lock survives a crash, confirm the prior process has stopped before removing only .state/lock. Keep the rest of .state.

- A payment made before workspace creation goes to MANUAL_REVIEW. The order can already exist and reduce stock. Keep the original timestamp and reconcile it separately. Never replay it with a different sale ID.
- Reports come from sync/watch, not manual imports. In Cmssy open the connection → Reports. Allow five minutes for a refund scan. A missing report can mean there were no new events. Check reportFailed and both scope grants. The report target is derived from the integration key.
- A refund in progress stays PENDING. A discrepancy needs review. Verify completed refunds against the payment before accounting for them in Cmssy. Physical receipt of a return is independent. This example never sends funds.
- Cancel a separate unpaid order in Sandbox and sync. Inspect stock on both sides. A paid order can require REFUND_REQUIRED. The connector only attempts automatic restoration when it can reconcile the pre-cancellation snapshot. Stop on REVIEW.
- The stock command only compares levels. The publish command with the same arguments can lower a dedicated test offer's quantity. It refuses to raise it. Never use absolute updates on a live offer with concurrent buyers.

### Periodic inventory reconciliation

Cmssy owns available stock. Enable this only for an isolated Sandbox seller with a single writer. Stop any previous worker first. Import a mapped order and use the offerId returned by `stock`, the matching line’s recordId from `import` and its exact SKU. Replace the example values in `.env`.

```dotenv
CMSSY_ALLOW_WRITES=on
CMSSY_SYNC_REPORTS=on
CMSSY_STOCK_LINKS='[{"offerId":"4001","recordId":"aaaaaaaaaaaaaaaaaaaaaaaa","sku":"QA-MUG"}]'
```

Run `npm start -- watch` or schedule `npm start -- sync` every 15 seconds. The worker starts a sweep at most once per minute even when no new order arrives. Each sync handles ten links and persists its position. An order backlog takes priority. Leave the links unset to disable this feature. Stop the worker and check pending commands before changing links.

- Two matching observations at least one minute apart trigger a signed quantity adjustment. A changed order cursor restarts the observation. The connector checks the event tail, stock and order mappings before writing. There is no transaction spanning both platforms.
- PENDING means observation or a command in progress. UPDATED means a confirmed command and matching quantities. ALIGNED requires no change. Inspect Inventory in the connection reports and the per-offer results in the worker output. Identical reports repeat hourly.
- REVIEW means check the mapping, stock source, pending orders and command history. For positive adjustments the example requires a matching imported sale. It reads checkout forms in pages of 100 and stops on incomplete, duplicated or changing pages. Never discard .state or manually publish while a command is outstanding. An unknown command remains blocked until its outcome is resolved.

#### Stockouts and replenishment

For a matched active offer, a stable Cmssy availability of zero triggers a stock update to zero. Allegro ends the offer asynchronously. Leave the worker running. It verifies ENDED, EMPTY_STOCK and zero before recording the stockout. It can also track a sell-out after observing the same listing active and then both inventories at zero.

When Cmssy has units again, the worker verifies the sales, sets stock on the ended listing, reads both inventories again and sends one ACTIVATE command for that same offer. It verifies the command and ACTIVE status on a later pass. A seller-ended listing, a changed mapping or an ambiguous write requires review. Never remove the journal to force a retry.

To test in an isolated workspace with no reservations, note the original quantity, set stock to zero in Cmssy and wait for the listing to end. Restore the original stock in Cmssy only. Check the same offer ID, available quantity and Inventory report after several sweeps. Polling is asynchronous and does not guarantee protection from overselling between reads.

#### Larger catalogs

Set `CMSSY_STOCK_LINKS_FILE=/absolute/path/to/stock-links.json` instead of the inline setting. The file contains the same JSON array, without surrounding shell quotes. Keep offer IDs, record IDs and SKUs unique. Restart watch after edits. A changed mapping restarts the sweep. Progress survives process restarts. Each run logs its batch, and the dashboard receives the combined result after the final batch so a successful last page cannot hide earlier problems.

At 15-second intervals, 1,000 offers take at least 100 syncs (about 25 minutes) per sweep plus API time. Allow two stable sweeps and confirmation for a correction. For faster processing on a large live shop, use an inventory change feed and durable workers instead of this Sandbox poller.

## Limits

Local files, a single worker, a small refund history and simple PLN orders only. No distributed locks, production hosting, variant matching or automatic refund settlement. For a live system use separate app credentials, protected token storage, durable state, retry and reconciliation jobs, monitoring and an operator queue. After the exercise stop the worker, switch CMSSY_ALLOW_WRITES off, revoke the temporary integration key and remove the app authorization in Sandbox.

## Maintenance

`npm ci` installs the optional formatter. The separate `npm run staging` acceptance test **writes** a simulated sale twice and cancels it. It requires a different disposable staging workspace with seller 123456789, QA-MUG at 50 units and its own CMSSY_STAGING_TOKEN. It does not use Allegro. Do not run that test against your Sandbox-linked workspace.

## Channel sales preview

Requires a Cmssy API with SaleLineInput.offer and SaleDocumentInput.soldAtPrecision.
Use a dedicated seller and workspace. Stop the old inventory worker before switching.
Set CMSSY_CHANNEL_NAMESPACE to the namespace used for listing bindings, and
CMSSY_CHANNEL_LINKS to a JSON array, for example

```json
[
  {"offerId":"4001","recordId":"aaaaaaaaaaaaaaaaaaaaaaaa","sku":"QA-MUG"},
  {"offerId":"4002","recordId":"aaaaaaaaaaaaaaaaaaaaaaaa","sku":"QA-MUG","externalId":"qa-publication-2"}
]
```

Omit externalId when the offer reference is the SKU. Never reuse an SKU while sales are in flight.
The product check requires products:read and cannot lock a concurrent catalog edit.
A mismatched receipt stops processing for manual review. Unmapped orders stop the event cursor.
Remove both legacy stock link settings. Only the channel worker should reconcile shared stock,
including after a cancellation. A stock review entry requires checking that reconciliation.
