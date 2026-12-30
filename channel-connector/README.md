# Channel connector for Cmssy

A marketplace connector that publishes, updates and ends offers on command, reports prices and quantities it read back, and imports offers and sales. The marketplace is a durable fake on disk, so the whole lifecycle runs offline.

Node.js 22.12+, plain npm, no runtime dependency besides the Cmssy SDK in real mode.

[English setup guide](./GUIDE.md) · [Konfiguracja po polsku](./GUIDE.pl.md)

## Try it offline

```sh
cd channel-connector
npm run demo
npm test
npm run conformance  # just the provider scenarios
```

Nothing is installed and no environment is read. The demo injects an in-memory Cmssy and walks one lifecycle: capabilities, categories and a schema, a publication with a price, a stock change, a content update, a second offer with the same SKU, a crash in the middle of a write, an offer import, a historical sale and an end.

See [Conformance](./conformance/README.md) to test another marketplace adapter.

## Connect a workspace

The hosted `listing` API is available across workspaces. Each integration needs explicit permissions. If the `listing` field is absent, the API is incompatible. A present field does not imply access. Use a separate empty test workspace. Create a new sales account for `demo-market` / `seller-1` and grant the same integration sales import and listing access. Sync replaces its declaration and full category catalog. Keep real accounts separate.

Grant `listings:schema`, `listings:commands`, `catalog:content`, `listings:import`, `listings:sync` and `sales:import`. A seller check must resolve to the configured account before the CLI writes. Use the environment or a private `.env` file (mode 600).

For API access, build `@cmssy/core/commerce` from the pinned SDK commit with pnpm 11.1.2.
Continue in the same shell. Reinstall the tarball after each `npm ci`.

```sh
example="$PWD"
build_dir="$(mktemp -d)"
git clone https://github.com/cmssy-io/cmssy-sdk.git "$build_dir/sdk"
cd "$build_dir/sdk"
git checkout --detach 8f89625596467e8c9da6775a51f241240be511c3
pnpm install --frozen-lockfile
pnpm --filter @cmssy/core build
cd packages/core
pnpm pack --pack-destination "$build_dir"
cd "$example"
npm install --no-save "$build_dir"/cmssy-core-*.tgz
```

| Variable | Value |
| --- | --- |
| `CMSSY_API_URL` | The full GraphQL address ending in `/graphql`. `https` only, `http` for a loopback host. No credentials, query or fragment. Redirects are refused. |
| `CMSSY_TOKEN` | The integration key (`ci_`). It names the workspace. Never printed. |
| `CMSSY_ACCOUNT_ID` | The 24-character ID of the marketplace account assigned to this integration. |

```sh
npm run doctor                       # read-only
npm run sync                         # one bounded scan, writes
npm run sync -- observe LISTING_ID OFFER_ID
npm run sync -- import "$SESSION_JSON" PASS
npm run sync -- sale SALE_ID
```

`doctor` never writes. It needs the account assigned to the integration for sales and for listings, and the scopes on both the connection and the key. It reports `PASS`, `WARN`, `FAIL` or `UNVERIFIED` per check. `listings:import` and `catalog:content` stay `UNVERIFIED`: the example does not probe content without an approved listing or start an import.

`sync` announces capabilities when they differ, reports categories and requested schemas, then claims at most 20 open commands. Offer import, sale import and a stock reading are explicit actions and never run in the scan.

## What a write may do

- Every write has one key: workspace, account, then the command, page or sale. State lives in `.state/<hash of address, workspace and account>/` and a journal opened under another scope is refused.
- A step is written to the journal and synced before it is sent. A torn last line is dropped on the next start.
- No write is repeated on a guess. After a lost answer the connector reads: the marketplace by request key, Cmssy by sale ID. Only what the API defines as an identical replay is sent again: the same command report, the same import page, the same category page.
- Run sync every 10-15 seconds. An adapter with an accepted asynchronous receipt can implement `pendingUntil(key)` returning the earliest follow-up read (Unix milliseconds) or null. After a null result the engine can keep APPLYING until that time if it precedes the server lease deadline minus 30 seconds. Sync resumes with reads only. Use the actual leaseUntil even on older servers.
- `UNKNOWN` is final for the connector. It reports the outcome to Cmssy when the lease allows, lists the command under `needsOperator` and never touches it again. An operator settles it in Cmssy.
- A price (contract 2) and a quantity (contract 3) are reported from a read made after the write, never from the request. A quantity write is conditional on the version Cmssy last saw.

## API

Everything is exported from `src/index.mjs`. Each factory takes its collaborators, so a test can inject faults.

```js
import {
  readConfig, connectCmssy, openJournal, openMarketplace,
  createFakeCmssy, createConnector, isOutcomeUnknown, describeError,
} from "./src/index.mjs";
```

| Export | Shape |
| --- | --- |
| `readConfig(env)` | `{ apiUrl, token, accountId, workspaceId, integrationId, scope }`. Throws `ConfigError`. |
| `connectCmssy(config, load?)` | The SDK commerce API. `load` defaults to `() => import("@cmssy/core/commerce")`. |
| `openJournal({ dir, scope })` | `{ get(key), put(key, entry), entries(), close() }`. Append-only, synced, single writer. |
| `openMarketplace({ dir, scope, clock?, faults? })` | The fake marketplace, see below. |
| `createFakeCmssy({ workspaceId, accountId, clock?, faults? })` | `{ listings, sales, operator, calls }`. `operator` queues commands and opens imports. `calls` lists every operation name. |
| `createConnector({ cmssy, marketplace, journal, config, clock?, faults? })` | `{ doctor(), sync({ maxCommands? }), observeStock({ listingId, externalOfferId }), importOffers({ session, pass, pageSize? }), importSale(saleId) }` |
| `plan(command, payload, namespace)` | `{ action }` for the marketplace or `{ reject }` for Cmssy. Pure. |
| `saleDocument(sale, identity)` | The `SaleDocumentInput` of one marketplace sale. Pure. |
| `tickingClock(start?, stepMs?)` | A clock that moves one step per read, for tests. |
| `isOutcomeUnknown(error)` | True unless the error is a clear refusal. |
| `describeError(error, secrets)` | A code and message with every secret removed. |

For an import, set `SESSION_JSON` to the intact object `{ "id": "...", "accountId": "...", "candidateId": "..." }` from the operator’s trusted `startImport` response. A bare ID cannot establish the target account. The server verifies the candidate, but the key cannot independently read the session.

The connector calls the SDK as `cmssy.listings.<operation>({ ...arguments })` with the GraphQL argument names and gets the field's value back: `effectiveCapabilities`, `announceCapabilities`, `schemaRequests`, `reportCategories`, `reportSchema`, `openCommands`, `command`, `claimCommand`, `reportCommand`, `observeStock`, `submitImportPage`. `connectCmssy` names any that the installed SDK lacks. Sales use `cmssy.sales.check(document)`, `cmssy.sales.import({ document, stock, offerSource: true })` and `cmssy.sales.result({ source, saleId, offerSource: true })`.

### Results

- `doctor()` returns `{ ok, checks: [{ name, status, detail }] }`. `ok` is false on any `FAIL`.
- `sync()` returns `{ announced, categories, schemas, commands: [{ commandId, operation, state, outcome?, reason? }], needsOperator: [commandId] }`.
- `observeStock()` returns `{ quantity, sourceVersion, observedAt, reconciled }`. `reconciled` is true when every sale on the account through the first read is imported and the offer version stayed stable. Only then it sends `salesReconciledThrough`.
- `importOffers()` returns `{ pass, pages, offers }`, `importSale()` returns `{ saleId, status, orderId, offers }`.
- A journal entry of a command moves `CLAIMING → CLAIMED → APPLYING → APPLIED → REPORTING → DONE`, or ends in `UNKNOWN` with a `reason` and `applied` (`true`, `false` or `null` when nobody knows). `REFUSED` is a claim that did not happen, and may be claimed again. Keys are `<workspace>/<account>/command/<id>`, `.../import/<session>/<pass>/<page>`, `.../sale/<id>` and `.../categories`.

- `refreshDecision(commandId)` reads a decision for an UNKNOWN command. It clears the local warning only on a matching SUCCEEDED or REJECTED receipt.

### Marketplace

Adapters receive an optional `{ deadlineMs }` in `apply(key, action, options)` and `result(key, options)`. Reserve time for the receipt before the lease ends. An adapter may implement `documentForSale(sale)` to map a full checkout. The engine verifies the sale ID, source and namespace, then waits for MATCHED attribution on every line before treating that mapped sale as reconciled. See [the Sandbox adapter](https://github.com/cmssy-io/connectors/blob/main/allegro-connector/CHANNEL.md).

`identity()` gives `{ marketplace, account, namespace }`. Reads: `categories()`, `schema(categoryId)`, `offer(id)`, `offers({ after, limit })`, `result(key)`, `sale(id)`, `sales()`. One write, `apply(key, action)`, returns the first result for a repeated key. Actions are `CREATE`, `CONTENT`, `PRICE`, `QUANTITY` (with `ifVersion`) and `STATE`. `seed(offer)` and `buy(offerId, quantity, soldAt?)` set up tests. A refusal is a `MarketplaceError` with a `code`. Anything else is an unknown outcome.

### Faults

`faults(point, detail)` runs at every step and may throw.

| Point | When |
| --- | --- |
| `cmssy.<operation>:before` | Nothing happened. |
| `cmssy.<operation>:after` | It happened and the answer is lost. |
| `marketplace.apply:before`, `marketplace.apply:after` | The same for a marketplace write. |
| `marketplace.<read>:before` | Before a marketplace read. |
| `connector.<state>` | Right after the journal recorded a state, in lower case: `claiming`, `claimed`, `applying`, `applied`, `reporting`, `done`, `unknown`, `refused`, `sending`. |

The connector takes any error from a marketplace write that is not a `MarketplaceError` as a lost answer and reads the result. To stop the process at a point, keep throwing from every later point too.

## Limits

If acquisition is interrupted, confirm no writer is running before removing an abandoned `journal.lock.guard` directory. Protect the journal like the key. It includes leases and offer data.

One process per account, local files, simple offers only. `PAUSE` and `RESUME` are not declared. The fake marketplace stands in for a real adapter: replace `src/marketplace.mjs` and keep its request keys and its conditional quantity write.

For a new offer an adapter can include `createdAt` from the verified offer in its readback. Supply UTC ISO 8601 with seconds and up to three fractional digits. Keep the actual precision. Omit unknown times. The connector ignores invalid values, future observations and times before its write attempt. For a time truncated to seconds, Cmssy uses the end of that second or an earlier verified observation. Ambiguous sales require review.
