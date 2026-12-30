# Channel connector guide

How a marketplace connector works with Cmssy listings: who does what, which scope each call needs,
what every step sends and how to recover when an answer is lost. [README](./README.md) describes the
example code. Polish: [GUIDE.pl.md](./GUIDE.pl.md).

> The hosted `listing` API is available across workspaces. Each integration needs explicit permissions.
> If the field is absent, the API is incompatible. A present field does not imply access.
> The demo still runs offline.
>
> An operator with `integrations:view` and `models:view` can check `query { listing { commandsEnabled } }`. If access is denied,
> verify the workspace and operator permissions. `false` means commands are disabled and command
> calls return `UNAVAILABLE`.
>
> `doctor` needs the account assigned to the integration for sales and
> for listings, and the scopes on both the connection and the key.
>
> Use a separate empty test workspace and a new test account. The marketplace runs on disk, but
> `sync` writes to Cmssy. It can replace the account's entire capability declaration and category
> tree and mark real commands as executed against the simulator.

## Two roles

| | Operator | Connector |
| --- | --- | --- |
| Signs in with | A session in the Cmssy panel | `Authorization: Bearer ci_...`, the key of one integration |
| Decides | Products, prices and quantities. Resolves uncertain outcomes | Nothing |
| Does | Sets up accounts, approves content, queues commands, settles unknown outcomes | Carries out commands on the marketplace and reports what it read back |

The connector never holds an operator credential. A step marked **operator** below cannot be done with
a key, whatever scopes it has. When the connector lacks a right, the operator grants it. The connector
does not work around it.

## The flow

```mermaid
sequenceDiagram
  autonumber
  participant O as Operator
  participant C as Cmssy
  participant K as Connector
  participant M as Marketplace
  O->>C: createAccount, assignListingIntegration
  K->>C: effectiveCapabilities(accountId)
  C-->>K: assignmentRevision, declarationRevision
  K->>C: announceCapabilities
  K->>C: reportCategories, page by page
  O->>C: requestSchema(categoryId, version)
  K->>C: schemaRequests
  K->>M: read the category schema
  K->>C: reportSchema
  O->>C: approveContentMapping, ensureDraft, saveDraft, validate
  O->>C: publish with the approved revisions
  K->>C: openCommands
  K->>C: claimCommand
  C-->>K: leaseToken for 300 s, payload
  K->>M: create the offer under a request key
  K->>M: read the offer back
  K->>C: reportCommand SUCCEEDED with the offer key and observedPrice
  Note over K,M: Answer lost - read by request key, never write again
  Note over O,C: Lease ran out or UNKNOWN - operator runs reconcileCommand
  O->>C: stockState, setStockPolicy
  K->>C: observeStock
  O->>C: read stockState again
  O->>C: updateStock
  K->>C: claimCommand, then reportCommand with observedStock
  M-->>K: a sale
  K->>C: salesImport.import with the offer key and soldAt
  O->>C: end
  K->>C: claimCommand, then reportCommand SUCCEEDED
```

## Run the example

Use Node.js 22.12 or later. Once downloaded, the demo and conformance tests need no account or network.

```sh
git clone https://github.com/cmssy-io/examples.git
cd examples/channel-connector
npm ci
npm run demo
npm run conformance
```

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

Complete [operator setup](#setup-operator) first. Then set these environment variables or put them
in a local `.env` file with mode `600`. Keep `.state/` private too. It contains the simulated
marketplace and a journal with lease tokens.

| Variable | Value |
| --- | --- |
| `CMSSY_API_URL` | Full HTTPS integration endpoint ending in `/graphql`. HTTP only on loopback, e.g. `http://127.0.0.1:4000/graphql` |
| `CMSSY_TOKEN` | The integration key (`ci_`). It names its workspace, so no other header is needed |
| `CMSSY_ACCOUNT_ID` | `SalesAccount.id` from the operator, 24 hex characters. Not the seller ID on the marketplace |

```sh
npm run doctor && npm run sync
```

A key cannot list accounts. Copy the account ID from the capabilities details in the integration
settings or the `createAccount` response. Use the server API address, omitting the `/public/…` path.

`doctor` checks access without writing. Expect `MISSING` and a declaration warning on a new account.
`sync` replaces the declaration and sends categories. Run `npm run doctor` again and check for
contract versions 1, 2 and 3. Repeating `sync` immediately with no changes should never republish.

### What the CLI covers

| Step | CLI | Reference |
| --- | --- | --- |
| Check access and capabilities without writing | `npm run doctor` | The queries in [Scopes](#scopes) |
| Announce capabilities, report categories and requested schemas, carry out up to 20 open commands | `npm run sync` | Sections 1 to 6 |
| Share a stock reading | `npm run sync -- observe LISTING_ID OFFER_ID` | Section 5 |
| Send one pass of an offer import | `npm run sync -- import "$SESSION_JSON" PASS` | Section 7 |
| Import one sale | `npm run sync -- sale SALE_ID` | Section 8 |
| `PAUSE`, `RESUME`, variant offers | Not declared by the example | GraphQL contract only |
| A declaration of contract 1 alone | Not declared by the example | [Contract 1 only adapter](#contract-1-only-adapter) |
| Signals (`listing.command`, `listing.changed`) | Not used, `sync` polls | Section 9 |
| Every operator step | Never | Cmssy panel or a session |

### Diagnostics

`doctor` reports `PASS`, `WARN`, `FAIL` or `UNVERIFIED`. Any `FAIL` sets a nonzero exit code.
`listings:import` and `catalog:content` stay `UNVERIFIED`. Verify the former by submitting an
import page and the latter by querying `listing.content` for a listing with an approved mapping
or claiming `PUBLISH` or `UPDATE_CONTENT`.

| You see | Cause | Fix |
| --- | --- | --- |
| Configuration refused | A non-loopback URL lacks HTTPS, does not end in `/graphql` or carries credentials | Correct `CMSSY_API_URL` |
| Missing SDK or `This @cmssy/core lacks listings` | `npm ci` ran after the SDK was installed | Install the tarball again |
| `Cannot query field "listing"` | Server lacks the listing API | Check the address and API version |
| `UNAUTHORIZED` "Invalid integration token" | Invalid key or disabled connection | Operator checks connection status and key validity |
| `FORBIDDEN` "Operation outside integration scope" | Operation or field outside the grant | Check the query and scopes on both the connection and the key |
| `FORBIDDEN` "Listing access denied" | Wrong workspace or account, or insufficient access | Operator checks workspace access, `CMSSY_ACCOUNT_ID`, `listingIntegrationId` and both scope lists |
| Status `MISSING` | Nothing announced under this assignment yet | `npm run sync` |
| Status `WITHDRAWN` | The last declaration was empty | Announce again |
| `UNAVAILABLE` on `openCommands` | Listing commands are disabled | Stop. The operator checks `commandsEnabled`. The connector cannot enable them |
| `STALE_ASSIGNMENT` | The operator reassigned the account | Read `effectiveCapabilities` again and use the new `assignmentRevision` |
| `FORBIDDEN` on claiming `PUBLISH` or `UPDATE_CONTENT` only | No `catalog:content` on the connection or the key | Operator grants it |
| Operator gets `UNSUPPORTED_CAPABILITY` | The operation and kind are not declared, or the price or stock contract is missing | Announce them |
| Operator's `validate` answers `STALE` | Categories or the schema were confirmed more than 24 hours ago | `npm run sync`, then operator `requestSchema`, then `npm run sync` again |
| Operator's `updateStock` answers `UNAVAILABLE` | No stock reading in the last 15 minutes | `npm run sync -- observe LISTING_ID OFFER_ID` |
| Sale line `UNCERTAIN_TIME` | `soldAtPrecision` omitted or `UNKNOWN` | For future sales, supply the true precision when known |

## Scopes

A scope must be on the connection **and** on the key. A key may select only the fields listed here.
Anything else is refused, also when the same type is readable by an operator.

| Operation | Minimum scope | Fields a key may select |
| --- | --- | --- |
| `listing.effectiveCapabilities` | `listings:read` or `listings:schema` | `status contractVersion priceContractVersion stockContractVersion assignmentRevision declarationRevision operations { operation kinds }` |
| `listing.announceCapabilities` | `listings:schema` | The same |
| `listing.schemaRequests` | `listings:schema` | `generation assignmentRevision nextCursor items { categoryId version requestRevision }` |
| `listing.reportCategories` | `listings:schema` | `generation page complete` |
| `listing.reportSchema` | `listings:schema` | `version digest conflict` |
| `listing.content` | `catalog:content` | `contractVersion contentRevision locale title description media attributes { key value }` |
| `listing.openCommands`, `listing.command` | `listings:commands` | Only `openCommands` wraps results in `nextCursor items { ... }`. `command` returns one result. Both expose `commandId listingId accountId operation contractVersion assignmentRevision listingRevision status attempt leaseUntil retryAfter error { code field }` |
| `listing.claimCommand` | `listings:commands`, plus `catalog:content` for `PUBLISH` and `UPDATE_CONTENT` | `leaseToken payload command { ... }` |
| `listing.reportCommand` | `listings:commands` | The command fields |
| `listing.observeStock` | `listings:commands` and stock contract 3 announced | Returns `Boolean` |
| `listing.submitImportPage` | `listings:import` on the key. The connection also holds `listings:sync` | `sessionId pass nextPage complete` |
| `salesImport.check`, `result`, `import` | `sales:import` | Sale fields. Of `offerSource` only `status` |
| Signal `listing.command` | `listings:commands` | Section 9 |
| Signal `listing.changed` | `events:read` and `listings:read` | Section 9 |

`listings:commands` alone cannot read capabilities. Add `listings:read` or `listings:schema`. For
everything the example does, grant `listings:schema`, `listings:commands`, `catalog:content`,
`listings:import`, `listings:sync` and `sales:import`.

The person who grants a scope must hold these permissions. Listing scopes add nothing to what the key
may do elsewhere in the API:

| Scope | Grantor needs |
| --- | --- |
| `listings:read`, `listings:schema` | `models:view` |
| `listings:import`, `listings:sync` | `models:view`, `models:edit` |
| `listings:commands` | `models:view`, `models:edit`, `models:publish` |
| `catalog:content` | `models:view`, `media:view` |
| `sales:import` | `orders:view`, `orders:manage` |

**Operator only:** `listing.commandsEnabled`, `salesImport.createAccount`, `assignAccount`, `assignListingIntegration`,
`listing.approveContentMapping`, `requestSchema`, `ensureDraft`, `saveDraft`, `validate`,
`setPricePolicy`, `setStockPolicy`, `publish`, `update`, `updatePrice`, `updateStock`, `pause`,
`resume`, `end`, `startImport`, `reviewImport`, `freezeImport`, `activateImport`, `cancelImport`,
`reconcileCommand`, `createSignalEndpoint`, `setSignals`.

## Setup (operator)

1. Create a sales channel. Imported orders are recorded in it and the listing price is calculated
   from it.
2. In Settings → Headless → Integrations add a connection and a key. Grant the scopes to both.
3. Register the seller account. `account` is the stable seller ID on the marketplace, not a display
   name. `integrationId` in the assignment is the connection that imports sales and needs
   `sales:import`.
4. Assign the listing integration. It is a second, separate assignment of the same account.

Use the operator session for these operations. Get the connection ID via `Connections` and use
it as `integrationId` for both assignments. Run each operation separately. Pass the channel's
`id` as `channelId`, then use `id` and `revision` from `createAccount` in `AssignListings`.

```graphql
query Connections {
  integration { list { id name enabled effectiveScopes } }
}

mutation Channel {
  salesChannel { create(input: { key: "marketplace", name: "Marketplace" }) { id key } }
}

mutation Account($channelId: ID!, $integrationId: ID) {
  salesImport {
    createAccount(
      marketplace: "demo-market"
      account: "seller-1"
      assignment: { name: "Demo Market", channelId: $channelId, integrationId: $integrationId }
    ) { id revision }
  }
}

mutation AssignListings($id: ID!, $revision: Int!, $integrationId: ID) {
  salesImport {
    assignListingIntegration(id: $id, expectedRevision: $revision, integrationId: $integrationId) {
      id revision listingIntegrationId listingAssignmentRevision
    }
  }
}
```

`id` is `CMSSY_ACCOUNT_ID`. `assignListingIntegration` works on an account without listings. With
listings it answers `CONFLICT` with reason `LISTING_TAKEOVER_REQUIRED`: take the catalog over with an
import (section 7). Pass `integrationId: null` to detach. Each change raises
`listingAssignmentRevision`, and everything the previous assignment declared or left open stops
counting for the new one.

## The contract

For listing calls that require `assignmentRevision` use the value from `effectiveCapabilities`.
For `submitImportPage`, the import session identifies the account. Sales identify a seller by
`marketplace` and `account`.

These examples show the GraphQL wire format. With the SDK call `listings.announceCapabilities(input)`
without a second wrapper. `claimCommand` decodes the data into `payload.fields`, `payload.offer`,
`payload.price` and `payload.stock` as applicable. If `payload.usable` is false, report
`REJECTED` with `UNSUPPORTED` without executing the command on the marketplace.

### 1. Capabilities

```graphql
query Capabilities($accountId: ID!) {
  listing {
    effectiveCapabilities(accountId: $accountId) {
      status contractVersion priceContractVersion stockContractVersion
      assignmentRevision declarationRevision
      operations { operation kinds }
    }
  }
}

mutation Announce($input: AnnounceListingCapabilitiesInput!) {
  listing { announceCapabilities(input: $input) { status declarationRevision } }
}
```

```json
{
  "input": {
    "accountId": "665f1c2ab7e4d90012ab34cd",
    "contractVersion": 1,
    "assignmentRevision": 1,
    "expectedRevision": 0,
    "priceContractVersion": 2,
    "stockContractVersion": 3,
    "operations": [
      { "operation": "PUBLISH", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_CONTENT", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_PRICE", "kinds": ["SIMPLE"] },
      { "operation": "UPDATE_STOCK", "kinds": ["SIMPLE"] },
      { "operation": "END", "kinds": ["SIMPLE"] },
      { "operation": "IMPORT", "kinds": ["SIMPLE"] }
    ]
  }
}
```

- The list replaces the whole declaration. An empty list withdraws everything.
- `PUBLISH` needs `END` for the same kind. Kinds are `SIMPLE` and `VARIANT`.
- `priceContractVersion: 2` needs `PUBLISH` or `UPDATE_PRICE`. `stockContractVersion: 3` needs
  `UPDATE_STOCK` and a conditional quantity write on the marketplace.
- `expectedRevision` is the current `declarationRevision`, `0` the first time. The same declaration
  sent again after a lost answer returns the stored one. `STALE_REVISION` carries
  `extensions.currentRevision`.
- A declaration grants nothing and proves nothing. Declare only what the adapter can do.

### 2. Categories

```graphql
mutation Categories($accountId: ID!, $assignmentRevision: Int!, $page: JSON!) {
  listing {
    reportCategories(accountId: $accountId, assignmentRevision: $assignmentRevision, contractVersion: 1, page: $page) {
      generation page complete
    }
  }
}
```

```json
{
  "snapshotId": "2026-12-28T10:00:00Z",
  "baseGeneration": 0,
  "mode": "FULL",
  "page": 0,
  "last": true,
  "items": [
    { "id": "home", "name": "Home", "parentId": null, "schemaVersion": null },
    { "id": "mugs", "name": "Mugs", "parentId": "home", "schemaVersion": "2026-01" }
  ],
  "removedIds": []
}
```

- `baseGeneration` is the `generation` that `schemaRequests` returns. Each committed snapshot raises
  it by one.
- Pages go in order from 0, at most 100 items each, 200 pages and 10,000 categories. A snapshot left
  unfinished for 15 minutes is dropped.
- `FULL` replaces the tree and takes no `removedIds`. `DELTA` adds, changes and removes.
- Every parent must be in the tree. Every leaf needs a `schemaVersion`.
- The same page again is safe. A different page under the same `snapshotId` and number is a `CONFLICT`.
- Report at least once a day. After 24 hours the tree counts as stale and the operator cannot publish.

### 3. Schemas

After the first `sync` the operator requests the mug schema with the current assignment revision.

```graphql
mutation RequestMugs($accountId: ID!, $assignmentRevision: Int!) {
  listing {
    requestSchema(accountId: $accountId, assignmentRevision: $assignmentRevision, categoryId: "mugs", version: "2026-01")
  }
}
```

Run `npm run sync` again. The connector reads the queue and reports the schema.

```graphql
query SchemaRequests($accountId: ID!, $after: String) {
  listing {
    schemaRequests(accountId: $accountId, first: 100, after: $after) {
      generation assignmentRevision nextCursor
      items { categoryId version requestRevision }
    }
  }
}

mutation Schema($accountId: ID!, $assignmentRevision: Int!, $categoryId: String!, $version: String!, $requestRevision: Int!, $schema: JSON!) {
  listing {
    reportSchema(accountId: $accountId, assignmentRevision: $assignmentRevision, contractVersion: 1, categoryId: $categoryId, version: $version, requestRevision: $requestRevision, schema: $schema) {
      version digest conflict
    }
  }
}
```

```json
{
  "fields": [
    { "id": "material", "label": "Material", "type": "ENUM", "required": true,
      "options": [{ "id": "ceramic", "label": "Ceramic" }, { "id": "glass", "label": "Glass" }] },
    { "id": "capacity", "label": "Capacity", "type": "INTEGER", "unit": "ml", "required": false, "min": 50, "max": 2000 }
  ]
}
```

- Types: `TEXT`, `INTEGER`, `DECIMAL`, `BOOLEAN`, `ENUM`, `MULTI_ENUM`. 1 to 200 fields, 5,000 options
  in all, 512 KB. Field IDs use letters, digits, `-` and `_`. `unit`, `min` and `max` belong to numbers,
  `maxLength` to text, `options` to enums. `requiredWhen` takes `{ field, operator: EQ | NEQ | IN, values }`.
- `version` must be the category's current `schemaVersion`, otherwise `STALE_REVISION`. An answer
  nobody asked for is `NOT_FOUND`.
- One version has one content. Other content for a known version returns `conflict: true` and the
  operator loses the schema. To change a schema, report the category with a new `schemaVersion`.

### 4. Content, publication and price

In the test account, prepare a published simple product with tracked stock, a unique
`QA-MUG` SKU and a channel price. Follow these steps as the operator.

1. Pick a product model, locale and title field from `contentModels`. Call `approveContentMapping`
   for the allowed fields, including an attribute keyed `sku` if the model exposes the SKU.
2. Call `ensureDraft` with the product's `recordId` and a unique `clientKey`. Keep the resulting
   `listingId` and `listingRevision`. Read `requirements` for `mugs` and substitute the current
   `digest` and `assignmentRevision` into the sample `selection` below.
3. Call `saveDraft` with the current `expectedRevision`. Run `validate` and fix any errors.
   The example declares price contract 2. Read `priceState` before publication. With the default
   `INHERIT` policy, pass its `priceRevision` as `expectedPriceRevision` even on the first publish.
   Omitting it gives `STALE_REVISION`. For an unpriced publication choose `EXTERNAL` explicitly.
4. Call `publish` with current `expectedRevision`, `assignmentRevision`, `expectedValidationRevision`
   and a new `clientKey`. For a price, include a fresh `expectedPriceRevision`. Run `npm run sync`
   and check for `SUCCEEDED` via `commandStatus`. Save `externalOfferId` from `listing.detail`.

```json
{
  "categoryId": "mugs",
  "schemaVersion": "2026-01",
  "schemaDigest": "...",
  "assignmentRevision": 1,
  "bindings": [{ "fieldId": "material", "mode": "SET", "type": "ENUM", "values": ["ceramic"] }]
}
```

The connector receives the approved content in the claim. It can also query that projection.

```graphql
query Content($accountId: ID!, $listingId: ID!, $expected: String) {
  listing {
    content(accountId: $accountId, listingId: $listingId, expectedContentRevision: $expected) {
      contractVersion contentRevision locale title description media
      attributes { key value }
    }
  }
}
```

`media` holds public URLs. `UNAVAILABLE` means no approved mapping, an unpublished product, an ended
listing or media that is not public. `STALE_REVISION` means the content changed since
`expectedContentRevision`.

Open commands, a claim and a report:

```graphql
query Open($accountId: ID!, $after: String) {
  listing {
    openCommands(accountId: $accountId, first: 20, after: $after) {
      nextCursor
      items { commandId listingId operation status contractVersion assignmentRevision listingRevision attempt leaseUntil retryAfter }
    }
  }
}

mutation Claim($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!) {
  listing {
    claimCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion) {
      leaseToken payload
      command { commandId status attempt leaseUntil }
    }
  }
}

mutation Report($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $contractVersion: Int!, $leaseToken: String!, $namespace: String, $externalOfferId: String, $observedPrice: ListingImportPriceInput) {
  listing {
    reportCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, contractVersion: $contractVersion, leaseToken: $leaseToken, outcome: "SUCCEEDED", namespace: $namespace, externalOfferId: $externalOfferId, observedPrice: $observedPrice) {
      commandId status error { code field }
    }
  }
}
```

`openCommands` lists `PENDING`, `CLAIMED` and `UNKNOWN` commands of the current assignment. Only
`PENDING` can be claimed. Pass the three numbers of the listed command back unchanged. The payload of
a priced publication:

```json
{
  "price": { "amountMinor": 1230, "currency": "PLN", "priceRevision": "...", "taxRate": 23, "observed": null },
  "categoryId": "mugs",
  "schemaVersion": "2026-01",
  "schemaDigest": "...",
  "values": [{ "fieldId": "material", "type": "ENUM", "values": ["ceramic"], "unit": null, "source": "SET" }],
  "clearFields": [],
  "content": { "contractVersion": 1, "contentRevision": "...", "locale": "en", "title": "QA Mug", "description": null, "media": [], "attributes": [] }
}
```

| Operation | Payload | `SUCCEEDED` must carry |
| --- | --- | --- |
| `PUBLISH` | Content, category, values, `price` on contract 2 | `namespace`, `externalOfferId`, `observedPrice` on contract 2 |
| `UPDATE_CONTENT` | The same without `price`, plus the offer key | Nothing more |
| `UPDATE_PRICE` | `price` and the offer key | `observedPrice` |
| `UPDATE_STOCK` | `stock` and the offer key | `observedStock` |
| `PAUSE`, `RESUME`, `END` | The offer key | Nothing more |

- `contractVersion` of the command decides: 1 plain, 2 with a price, 3 with a quantity. An
  observation on any other version or outcome is `INVALID_INPUT`.
- `namespace` (up to 64 characters) and `externalOfferId` (up to 256) are the offer key, case-sensitive
  and unique per account. After `PUBLISH` Cmssy sends them with every command. Sent back on a later
  report they must match.
- `amountMinor` is the gross price of one unit in minor units, a positive integer.
- `observedPrice` is `{ amountMinor, currency, observedAt }` read from the marketplace **after** the
  write, with `observedAt` at or after the claim. Never echo the request. Another amount is saved as a
  price conflict, and price writes stop until the operator resolves it.
- `price.observed` on `UPDATE_PRICE` is `{ amountMinor, currency }`, the price Cmssy last read, or
  `null` for the first explicit update of a manual price. Read the live price before writing:
  - Live price equals the target: send no write, report `SUCCEEDED` with the read as `observedPrice`.
  - `observed` is `null`: write. There is nothing to compare with.
  - Live price equals `observed`: write.
  - Anything else, another currency included: the seller changed it. Write nothing and report
    `REJECTED` with `errorCode` `REJECTED`. The example names it `PRICE_CONFLICT` locally.
  - A missing or malformed `observed` is `REJECTED` without a read.

  A seller can still change the price between the read and the write. Only allow unattended
  updates if the marketplace enforces a conditional write or guarantees one writer.
  After success the adapter returns the saved receipt for the same key. A comparison refusal
  has no adapter receipt. The connector journals the rejection and retries only its report.
  A scan never writes prices. A v2 publication can set the initial price.
- Other outcomes: `REJECTED` with `errorCode` `INVALID_FIELD` (and `field`, a field ID of the listing),
  `UNSUPPORTED`, `RATE_LIMITED` (and `retryAfterSeconds`, 1 to 86400), `REJECTED` or `UNAVAILABLE`; or
  `UNKNOWN`. A rejection returns the listing to its previous intent and fails a command that waited
  behind it with `DEPENDENCY_FAILED`.

### 5. Stock, zero included

The operator reads `stockState.stockRevision` then calls `setStockPolicy` with that revision.
Choose `SHARED` for the test product. The default `EXTERNAL` leaves quantity control outside Cmssy.
A policy change alone sends no command.

```graphql
query Stock($accountId: ID!, $listingId: ID!) {
  listing {
    detail(accountId: $accountId, listingId: $listingId) { listingRevision assignmentRevision externalOfferId }
    stockState(accountId: $accountId, listingId: $listingId) {
      mode stockRevision observedQuantity desiredQuantity blockedReason
    }
  }
}

mutation EnableSharedStock($accountId: ID!, $listingId: ID!, $revision: String!) {
  listing {
    setStockPolicy(accountId: $accountId, listingId: $listingId, expectedStockRevision: $revision, mode: "SHARED", automatic: false) {
      mode stockRevision
    }
  }
}
```

Run `npm run sync -- observe LISTING_ID OFFER_ID` to share a reading. The operator reads
`stockState` again. If quantities differ and nothing blocks the change, queue `updateStock`
with the **new** `expectedStockRevision`, current `expectedRevision` and `assignmentRevision`
and a unique `clientKey`. Run `npm run sync`. Verify that `observedQuantity` matches the target.

The connector shares a reading as follows.

```graphql
mutation Observe($accountId: ID!, $assignmentRevision: Int!, $listingId: ID!, $namespace: String!, $externalOfferId: String!, $observedStock: ListingStockObservationInput!, $through: DateTime) {
  listing {
    observeStock(accountId: $accountId, assignmentRevision: $assignmentRevision, listingId: $listingId, namespace: $namespace, externalOfferId: $externalOfferId, observedStock: $observedStock, salesReconciledThrough: $through)
  }
}
```

```json
{ "observedStock": { "quantity": 7, "observedAt": "2026-12-28T10:00:00.000Z", "sourceVersion": "v41" } }
```

- `sourceVersion` is the marketplace's version of the quantity. It changes whenever the quantity does.
  The same version with another quantity is refused.
- A reading older than 15 minutes is `STALE_REVISION`. So is one older than the last one saved.
- `salesReconciledThrough` states that every sale up to that time is imported. Without it reaching
  the reading, Cmssy lowers the offer but will not raise it.
- The reading returns `CONFLICT` while a stock command is claimed or unknown.

The claim of `UPDATE_STOCK` carries:

```json
{ "stock": { "quantity": 0, "expectedQuantity": 7, "sourceVersion": "v41", "stockRevision": "...", "epoch": 3 },
  "namespace": "demo-offers", "externalOfferId": "offer-1" }
```

Write `quantity` only if the offer still has `sourceVersion`. Then read the offer and report
`observedStock` with the quantity and version the marketplace shows now, `observedAt` at or after the
claim. If the version changed, skip the write, report `REJECTED` and share a new reading.
The simulator also changes the versions of sibling offers when the same SKU sells. A real adapter
must account for shared inventory when it checks whether replenishment is safe.

**Zero is a quantity.** `0` is a valid target and a valid observation. A paused listing has target 0.
Send it like any other number and report `"quantity": 0`. Do not treat it as empty, and do not report
`END`: if the marketplace closes a sold-out offer by itself, the listing and its offer key stay open
in Cmssy until an `END` command. Zero can still be sent for a product that is no longer on sale, and
a quantity can still be lowered after a rejected edit. Neither allows raising it.

### 6. End

For the late sale exercise, simulate the purchase in section 8 before this step.

`END` closes the offer key at the time of the report. A sale made before that time still finds its
listing, also when it is imported later. Declaring `PUBLISH` without `END` is refused, so every
published offer can be closed. The same offer key may be published again after the end.

### 7. Offer import

For an account that already has offers. It also is the only way to take over a catalog from another
connector.

1. **Operator** `startImport(accountId, candidateId, expectedRevision)` and supplies the returned `{ id accountId candidateId }` object as JSON in `SESSION_JSON`. Use a trusted operator handoff. The key cannot read the session to verify its account.
   The candidate holds `listings:import` and `listings:sync`. A session lives 24 hours.
2. **Connector** sends pass 1.
3. **Operator** `reviewImport`: `ACCEPT`, `MAP` or `SKIP` for every offer.
4. **Operator** `freezeImport(previousStopped: true)`: the previous system is stopped.
5. **Connector** sends pass 2, identical to pass 1.
6. **Operator** `activateImport(confirm: true)`: the candidate becomes the listing integration and the
   accepted offers get their offer keys.

```graphql
mutation ImportPage($sessionId: ID!, $pass: Int!, $page: Int!, $final: Boolean!, $checkpoint: String!, $offers: [ListingImportOfferInput!]!) {
  listing {
    submitImportPage(sessionId: $sessionId, pass: $pass, page: $page, final: $final, checkpoint: $checkpoint, kinds: ["SIMPLE"], offers: $offers) {
      sessionId pass nextPage complete
    }
  }
}
```

```json
{ "namespace": "demo-offers", "externalOfferId": "offer-1", "sku": "QA-MUG", "state": "ACTIVE", "fingerprint": "v41",
  "price": { "amountMinor": 1230, "currency": "PLN", "observedAt": "2026-12-28T10:00:00.000Z" } }
```

- Pages are zero based, at most 200 offers, 500 pages and 20,000 offers. Only the final page may be
  empty. `state` is `ACTIVE` or `PAUSED`.
- `checkpoint` and `kinds` stay the same for a whole pass. `fingerprint` changes when the offer does.
- The same page again is safe. A changed page is a `CONFLICT`. In pass 2 any difference in offers,
  fingerprints or price amounts cancels the session: the source moved, start over.

### 8. Sales and their offer

Include the offer key on every line. Replace the sample IDs and sale time with simulator values.
On a new test account, do this **before ending the offer**. Set stock to 5, confirm the price
and expose an approved content attribute named `sku` with value `QA-MUG`. Set the same unique
SKU on the product in Cmssy. Run the snippet once from `channel-connector`. Replace `offer-1`
with the actual simulator offer ID. Each run creates a new purchase in the local simulator only.

```sh
node --env-file-if-exists=.env --input-type=module <<'JS'
import { openJournal, openMarketplace, readConfig } from "./src/index.mjs";
const { scope } = readConfig(process.env);
const dir = ".state/" + scope.slice(0, 16);
const journal = openJournal({ dir, scope });
try {
  const market = openMarketplace({ dir, scope });
  const offer = await market.offer("offer-1");
  if (offer?.sku !== "QA-MUG") throw new Error("Check offer ID and SKU mapping");
  console.log(market.buy(offer.id, 2).id);
} finally {
  journal.close();
}
JS
```

Keep the printed sale ID. To exercise a late import, end the offer as in section 6, then run
`npm run sync -- sale SALE_ID` with that ID. This command **writes an order in your test workspace**.
Expect `IMPORTED`, `MATCHED` and 3 units in Cmssy. Repeat just the import. The order ID and stock
should stay the same.

With the SDK, check that `(await sales.check(document)).accountId` matches `CMSSY_ACCOUNT_ID`.
Pass `offerSource: true` to both `sales.import` and `sales.result` to read attribution status.
For `NEEDS_MAPPING` or `blocked: true` an operator needs to resolve the issue before the connector
can confirm sales reconciliation.

Use the following mutation as an alternative to the CLI import. The sample assumes two units
at PLN 12.30 each including 23% VAT. Send the actual purchase data, including the line ID,
name, price and recalculated totals. Keep the entire document unchanged on retry.

```graphql
mutation ImportSale($document: SaleDocumentInput!) {
  salesImport {
    import(document: $document, stock: { mode: LOCAL }) {
      id status orderId blocked
      lines { lineId problem offerSource { status } }
    }
  }
}
```

```json
{
  "document": {
    "source": { "marketplace": "demo-market", "account": "seller-1" },
    "saleId": "sale-7",
    "soldAt": "2026-12-28T10:01:00.123Z",
    "soldAtPrecision": "MILLISECOND",
    "currency": "PLN",
    "pricesIncludeTax": true,
    "taxRounding": "PER_LINE",
    "lines": [
      { "id": "sale-7-1", "name": "QA Mug", "sku": "QA-MUG", "quantity": 2, "unitPrice": 1230,
        "discount": 0, "total": 2460, "tax": 460, "taxRate": 23,
        "offer": { "namespace": "demo-offers", "externalOfferId": "offer-1" } }
    ],
    "totals": { "subtotal": 2460, "discount": 0, "shipping": 0, "tax": 460, "total": 2460 }
  }
}
```

Cmssy looks up which listing held that offer key **at `soldAt`**, not now, and saves the answer with
the sale. It never changes afterwards.

| `offerSource.status` | Meaning |
| --- | --- |
| `MATCHED` | The key belonged to one listing at that time |
| `MISSING_ID` | The line has no `offer` |
| `UNCERTAIN_TIME` | `soldAtPrecision` is omitted or `UNKNOWN`, or `soldAt` is in the future |
| `UNBOUND` | No listing held the key at that time |
| `AMBIGUOUS` | The key changed hands inside the stated second or instant |
| `CONFLICT` | The `listingId` hint or the product found by SKU contradicts the listing |
| `PENDING_MAPPING` | Matched, but the line has no product yet |
| `LEGACY` | Imported before attribution existed |

`SECOND` needs the key to be held for the whole UTC second. A key sees only `status`. The listing,
the binding and the channel at the time of sale are for the operator. A sale is one record per
marketplace, account and `saleId`: after a lost answer ask `salesImport.result` and send the same
document again only when it answers `null`.

### 9. Signals (optional)

The operator creates an endpoint with `listing.createSignalEndpoint(integrationId, url)`. The secret
is shown once. A signal names what changed and nothing else:

```json
{ "eventId": "listing.command:665f1c2ab7e4d90012ab34ce:1", "contractVersion": 1, "workspaceId": "...",
  "accountId": "...", "listingId": "...", "commandId": "...", "listingRevision": 4,
  "assignmentRevision": 1, "occurredAt": "2026-12-28T10:00:00.000Z" }
```

Read the command with the key. A signal can be late, doubled or lost, so scan `openCommands` as well.

## Contract 1 only adapter

Use this for an adapter whose price and quantity are managed outside Cmssy. The reference connector
above declares contracts 2 and 3 and its instructions stay as written. The example CLI always
announces 2 and 3, so apply these steps in your own adapter.

1. **Connector** announces contract 1 with `PUBLISH` and `END`. `PUBLISH` requires `END` for the
   same kind. Leave out `priceContractVersion`, `stockContractVersion`, `UPDATE_PRICE` and
   `UPDATE_STOCK`. `expectedRevision` is the current `declarationRevision`.

```json
{
  "input": {
    "accountId": "665f1c2ab7e4d90012ab34cd",
    "contractVersion": 1,
    "assignmentRevision": 1,
    "expectedRevision": 0,
    "operations": [
      { "operation": "PUBLISH", "kinds": ["SIMPLE"] },
      { "operation": "END", "kinds": ["SIMPLE"] }
    ]
  }
}
```

2. **Operator** reads `priceState` and passes the current `priceRevision` as `revision` to the
   mutation below. Use an operator session with `integrations:view`, `models:view`, `models:edit`
   and `models:publish`. Publication also requires `media:view`. Leave the stock
   policy at its default `EXTERNAL`. Omit `expectedPriceRevision` on `publish`. This declaration
   does not support `updatePrice` or `updateStock`.

```graphql
query ReadPrice($accountId: ID!, $listingId: ID!) {
  listing {
    priceState(accountId: $accountId, listingId: $listingId) { mode priceRevision conflict }
  }
}

mutation ExternalPrice($accountId: ID!, $listingId: ID!, $revision: String!, $resolve: Boolean) {
  listing {
    setPricePolicy(
      accountId: $accountId, listingId: $listingId,
      mode: "EXTERNAL", expectedPriceRevision: $revision, resolveConflict: $resolve
    ) { mode priceRevision conflict }
  }
}
```

   Omit `resolve` when `conflict` is false. If it is true, check the channel price. Only if you
   accept it, pass `resolve: true` with the current revision. Choosing `EXTERNAL` alone leaves
   the conflict in place. Confirm `conflict: false` before publishing.

3. **Connector** claims `PUBLISH` with `contractVersion` 1. Expect no `price` in the payload. Report
   `SUCCEEDED` with `namespace` and `externalOfferId` only. Send no `observedPrice` or
   `observedStock` and do not call `observeStock`.
4. `END` and sale import work as in sections 6 and 8.
5. Contract 1 also supports `IMPORT` and `UPDATE_CONTENT` for `SIMPLE`, next to `PUBLISH` and `END`.
   Add them to the declaration only if the adapter carries them out.

## Pitfalls and recovery

**Never repeat a write on a guess.** A timeout does not say the write failed.

| After a lost answer to | Do |
| --- | --- |
| A marketplace write | Read the result by its request key. Never create or change again |
| `claimCommand` | Nothing. The lease token came once and is gone. Leave the command to the operator |
| `reportCommand` | Send the **same** report with the same lease token. It is accepted even after the lease. A report that differs in anything, also in `observedAt`, is `IDEMPOTENCY_CONFLICT`, so store the report before sending it |
| `announceCapabilities`, `reportCategories`, `submitImportPage` | Send the same input again |
| `observeStock` | Send the same reading again |
| `salesImport.import` | Ask `salesImport.result` first |

Use the marketplace creation timestamp from the verified offer readback as `offerCreatedAt` on a successful PUBLISH. This covers sales that arrive while the publication receipt is pending. Omit it when the marketplace provides no reliable time. Cmssy then starts the binding at confirmation. Never substitute the time of claim.

**The lease is 300 seconds and cannot be extended.** A claimed command whose lease ran out shows as
`UNKNOWN` and its listing as `REVIEW`. The connector can no longer settle it, and a first report after
the deadline is a `CONFLICT`. If the outcome on the marketplace is not known before the deadline,
report `outcome: "UNKNOWN"` and stop.

**`UNKNOWN` belongs to the operator.** Nothing else moves for that listing until they check the
marketplace account and settle the command:

```graphql
mutation Reconcile($accountId: ID!, $commandId: ID!, $assignmentRevision: Int!, $listingRevision: Int!, $attempt: Int!, $effectiveAt: String) {
  listing {
    reconcileCommand(accountId: $accountId, commandId: $commandId, assignmentRevision: $assignmentRevision, listingRevision: $listingRevision, attempt: $attempt, decision: "APPLIED", evidenceRef: "ticket-1042", namespace: "demo-offers", externalOfferId: "offer-1", effectiveAt: $effectiveAt) {
      commandId status
    }
  }
}
```

`APPLIED` needs the offer key, the real `effectiveAt` for `PUBLISH` and `END`, `observedPrice` on
contract 2 and `observedStock` on contract 3. `NOT_APPLIED` is only for a write that cannot have
happened. The decision is final. The connector's part is to keep what it knows: the request key, the
time and the last reading. `listing.unsettledCommands` lists them, also those of a former assignment.

**More to watch:**

- **A claim can end the command.** Cmssy checks the approval again at claim. If price, stock, content
  or the schema moved, the command is rejected and the claim returns that error. After any claim
  error read `listing.command` and act only on `PENDING`.
- **A reading moves the stock revision.** A reading shared between the operator's `updateStock` and
  the claim makes that claim fail. Read before the approval, not after.
- **Wait for `retryAfter`.** After `RATE_LIMITED` the listing takes no new command until then.
- **Reassignment.** Commands of a former assignment answer `FORBIDDEN`. Drop them and do not report
  them late.
- **A scope on the connection is not enough.** The key needs it too. A new key starts without it.
- **One process per account.** Two writers split the journal that makes a repeat safe.
- **Import comes before assignment.** A new candidate taking over an existing catalog sends both
  passes with `listings:import` before it receives the listing assignment or announces capabilities.
- **Stop the old connection first.** Switch the previous system off outside Cmssy before
  `freezeImport`. `previousStopped: true` only states that it was done.
- **After takeover start fresh.** Reload the account settings to pick up the new
  `listingAssignmentRevision`. The operator approves the content again on the new assignment,
  including the explicit `sku` attribute, before publishing.
- **The final import page can be repeated.** If the connection failed after the server accepted it,
  resend the identical page while the session is open. Keep the same key throughout pass 2,
  including retries. If the key changes during verification, restart the import.
- **`MULTI_ENUM` has no `maxSelections` in v1.** Show the marketplace cap in the field `label` and
  enforce it in the connector or on the marketplace before applying a change.
- **Offer IDs are case-sensitive.** `T1` and `t1` are two offers. Never change the case when storing,
  comparing or sending them.
- **Include each line ID.** The `offerSource` field identifies the source of the sale. Supply the SKU
  when known. Otherwise omit it and handle `NEEDS_MAPPING`. Use a verified tax rate and a supplied or
  reliably calculated tax amount. Pause import if you cannot establish both.
- **Separate offer and sale inventory.** With `EXTERNAL` policies the marketplace owns the offer's
  price and quantity and Cmssy sends no price or stock commands. `stock: { mode: LOCAL }` on a sale
  import is separate. Cmssy deducts tracked stock only when it can cover the entire order.
  A shortage blocks the order without a partial deduction. Neither case writes to the marketplace.
- **Verify uncertain writes.** Recover with the durable request key and a
  read, then report what the marketplace shows. Without proof report `UNKNOWN`. No blind retry.

| Code | What to do |
| --- | --- |
| No answer, timeout, 5xx | The table above |
| `FORBIDDEN` | Stop. Repeating does not help, the operator checks assignment and scopes |
| `STALE_ASSIGNMENT` | Read `effectiveCapabilities`, start again with the new revision |
| `STALE_REVISION` | Read the current state and decide again |
| `CONFLICT`, `IDEMPOTENCY_CONFLICT` | Do not repeat. The state or the input differs from what is stored |
| `UNSUPPORTED_VERSION`, `UNSUPPORTED_CAPABILITY` | Announce what the connector supports |
| `UNAVAILABLE` | A precondition is missing. See [Diagnostics](#diagnostics) |
| `INVALID_INPUT`, `BAD_USER_INPUT`, `NOT_FOUND` | Correct the input |

Errors come as `errors[0].extensions.code`, mostly with HTTP 200. Keep keys, lease tokens and customer
data out of logs and reports.
