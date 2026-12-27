# Allegro Sandbox connector for Cmssy

One seller, one isolated Cmssy staging workspace, PLN and simple SKUs with stock managed by Cmssy. The connector runs as a standalone Node.js process. It cannot reach production through configuration. No npm package or runtime dependencies are required.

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

## Run against test services

You need access to Cmssy staging (api.cmssy.dev), a dedicated workspace with commerce enabled, and separate buyer and seller accounts in [Allegro Sandbox](https://apps.developer.allegro.pl.allegrosandbox.pl/). Without staging access, use the offline demo. Use disposable offers and orders only.

1. Register a Device Flow app as the seller. Grant read access for profile, orders, payments, returns and offers. Offer writes are required for stock changes, including automatic restoration after cancellation. See the [OAuth guide](https://developer.allegro.pl/tutorials/uwierzytelnianie-i-autoryzacja-zlq9e75GdIR).
2. Copy `.env.example` to `.env` in this directory. Set ALLEGRO_CLIENT_ID and ALLEGRO_CLIENT_SECRET. Run `npm start -- login`, approve in the seller account and save the printed seller ID as ALLEGRO_SELLER_ID. Run `npm start -- whoami` to verify it. Treat the login URL as sensitive.
3. Create a sales channel and an enabled integration in Cmssy under Settings → Headless. Grant the integration **and its key** `sales:import`, `sales:payments`, `orders:read`, `orders:cancel`, `inventory:read`, `products:read` and `sync:report` for the full exercise. Under Marketplace accounts, link `allegro`, the seller ID, channel and integration.
4. Set CMSSY_TOKEN to that integration key, CMSSY_WORKSPACE to orgSlug/workspaceSlug, CMSSY_SYNC_REPORTS to on and CMSSY_REPORT_TARGET to the integration ID. The key selects the workspace. The workspace string isolates local state only. Use a separate checkout per seller and workspace. Protect .env and .state, which contain credentials and synchronization history.
5. Create a tracked, variant-free product with SKU QA-MUG and ten units. Use the same external ID for one Sandbox offer. Buy one mug with free shipping, then simulate online payment. Set SHIPPING_VAT for paid shipping and FALLBACK_VAT only when the missing line rates are known. Supply percentages like 23. Never guess a rate.

### One order

```sh
npm start -- list
# Replace FORM_ID with a READY_FOR_PROCESSING checkout form ID.
npm start -- check FORM_ID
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

- Reports come from sync/watch, not manual imports. In Cmssy open the connection → Reports. Allow five minutes for a refund scan. A missing report can mean there were no new events. Check reportFailed and both scope grants. Change CMSSY_REPORT_TARGET when replacing an integration.
- A refund in progress stays PENDING. A discrepancy needs review. Verify completed refunds against the payment before accounting for them in Cmssy. Physical receipt of a return is independent. This example never sends funds.
- Cancel a separate unpaid order in Sandbox and sync. Inspect stock on both sides. A paid order can require REFUND_REQUIRED. The connector only attempts automatic restoration when it can reconcile the pre-cancellation snapshot. Stop on REVIEW.
- The stock command only compares levels. The publish command with the same arguments can lower a dedicated test offer's quantity. It refuses to raise it. Never use absolute updates on a live offer with concurrent buyers.

## Limits

Local files, a single worker, a small refund history and simple PLN orders only. No distributed locks, production hosting, variant matching or automatic refund settlement. For a live system use separate app credentials, protected token storage, durable state, retry and reconciliation jobs, monitoring and an operator queue. Keep Sandbox data out of production.

## Maintenance

`npm ci` installs the optional formatter. The separate `npm run staging` acceptance test **writes** a simulated sale twice and cancels it. It requires a different disposable staging workspace with seller 123456789, QA-MUG at 50 units and its own CMSSY_TOKEN. It does not use Allegro. Do not run that test against your Sandbox-linked workspace.
