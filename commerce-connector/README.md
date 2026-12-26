# Commerce connector

An ERP owns the stock and cmssy sells from it. This is a reference connector for that case, with
a small ERP simulator. It speaks plain HTTP and GraphQL, so every step is visible, and can use the SDK
instead: see [With the SDK](#with-the-sdk). Replace
[`src/erp.ts`](./src/erp.ts) with calls to your system and keep the rest.

> **Not available to customers yet.** A cmssy server refuses the `inventory.command` subscription
> with `BAD_USER_INPUT` unless it runs with `EXTERNAL_COMMERCE=on`.

## Two APIs

| | Admin API | Public store API |
| --- | --- | --- |
| Address | `https://api.cmssy.io/graphql` | `https://api.cmssy.io/public/<org>/<workspace>/graphql` |
| Who calls it | Your server | The shop, for a buyer |
| Sign-in | `Authorization: Bearer ci_...`, the key of one integration | `x-cart-session` for a cart, the order's `accessToken` for an order |
| Can do | What the scopes of the integration allow | Read what is public, buy, look at one's own order |

A `ci_` key never belongs in a browser. It also names its workspace, so no other header is needed.

## Run it

You need Node 22, a workspace without products, and a public https address. The connector listens on
`127.0.0.1` only, so put a proxy or a tunnel in front of it.

```bash
pnpm install
cp .env.example .env     # fill it in
pnpm run connect         # product, integration, key, webhook, handover of the stock
pnpm start               # leave it running
pnpm run qualify         # in a second terminal, takes about 3 minutes
pnpm run changes         # prints a copy of the orders
```

`connect` writes the key and the webhook secret to `data/connection.json`, readable by you only, and
never prints them. When it stops half-way, correct what it names and run it again. If a step was done
but its answer never came, `connect` makes it again. Look in the panel first and remove a model, a
product, a connection or a webhook endpoint that `data/connection.json` does not name.

A test run sells its test items: it needs 2 free units of one and 1 of the other. `pnpm start` counts
them anew, so restart it before you run `qualify` again.

## Step by step

### 1. Integration, key and scopes

| Scope | Needed for |
| --- | --- |
| `inventory:read`, `inventory:sync` | Read the stock, own it, send numbers |
| `inventory:confirm` | Receive stock commands and report their results |
| `references:read`, `references:write` | Map ERP items to products |
| `products:read`, `orders:read`, `events:read` | Read the change feed and the objects it names |
| `sales:import` | Import marketplace sales |

Ask only for what you use. You can grant only scopes you hold yourself.

### 2. Map items to products and variants

```graphql
mutation Bind {
  reference {
    bind(
      key: { externalType: "item", externalId: "SHIRT-M" }
      target: { kind: VARIANT, id: "665f1c2ab7e4d90012ab34cd", variantId: "3f0c1a52-7a0e-4a55-9a3b-0c7f4b1d2e60" }
    ) { status version }
  }
}
```

Binding the same pair again is safe. Another target for a known key answers `CONFLICT`. Resolve up to
100 keys at once with `reference.resolveMany`.

### 3. Take commands

cmssy sends each stock command as the webhook `inventory.command`:

```json
{
  "event": "inventory.command",
  "data": {
    "workspaceId": "...",
    "command": {
      "key": "...", "action": "reserve", "orderId": "...", "poolId": "...", "attemptId": "...",
      "epoch": 1, "qualification": false, "expiresAt": "2026-12-24T12:00:00.000Z",
      "lines": [{ "itemId": "...", "quantity": 1, "recordId": "...", "variantId": null }]
    }
  }
}
```

- **`itemId` is the order line, not your item.** The product is `recordId` and `variantId`. Only in a
  test run (`qualification: true`) `recordId` is missing and `itemId` is the ERP item.
- `reserve` holds the whole basket or nothing, until `expiresAt`.
- `commit` turns the hold into a sale. `release` ends it, also when it has already expired.
- `restock` puts back exactly the listed units, for a return.
- `attemptId` connects `commit` and `release` with their `reserve`.

Save the effect and the result under `key` in one transaction, then answer 200. A repeated key gets
the saved result and never a second effect.

### 4. Report the result

HTTP 200 only says that the command arrived. The order moves on after this:

```graphql
mutation Report($orderId: ID!, $poolId: ID!, $key: String!) {
  order {
    reportExternalOperation(input: { orderId: $orderId, poolId: $poolId, key: $key, result: SUCCEEDED }) { status }
  }
}
```

Reporting the same result again is safe. **A different result for the same key is a `CONFLICT` that no
call can undo**, so report only what your system recorded. If you do not know, stay silent.

### 5. Start and recover

On every start announce the version, then ask what cmssy still waits for:

```graphql
query Open {
  order {
    openExternalOperations(first: 50) {
      nextCursor
      items {
        orderId poolId qualification
        commands { key action status attemptId epoch expiresAt lines { itemId quantity } }
      }
    }
  }
}
```

Look each key up in your system and report what it says. When your system has never seen an `UNKNOWN`
`commit`, `release` or `restock`, its webhook was lost: carry it out now. The key makes a late webhook
harmless. Leave a `reserve` alone, cmssy ends it at its deadline. The lines name order lines only, so
remember which item each of them took. If you do not know it, stay silent.

### 6. Send stock numbers

`inventory.syncAvailability` takes the absolute number, a growing `sourceVersion` and the `epoch` of
your ownership. Give every reading its own version, also when the number is the same: a used version
with other input answers `CONFLICT`. Send a reading at least once a day, or the shop treats the number
as stale. It feeds the display only. The sale itself is decided by `reserve`.

### 7. Import a marketplace sale

The marketplace has sold it and your ERP has taken the units, so cmssy only writes it down:

```graphql
mutation Import($document: SaleDocumentInput!, $epoch: Int!) {
  salesImport {
    import(document: $document, stock: { mode: ERP, epoch: $epoch, reference: "WZ/2026/12/1" }) {
      id status orderId blocked lines { lineId problem }
    }
  }
}
```

It sends no command. After a timeout send the same document again.

### 8. Payment, shipment and return

The shop passes `acceptsPendingReservation: true` to `cart.checkout`. It gets the order at once, before
the ERP has answered, and shows it as waiting. Without that flag a checkout of external stock answers
`CONFLICT` and writes no order, so a shop that does not know this state cannot sell by mistake.

The shop asks whether the buyer may pay, and calls the payment provider itself:

```graphql
query Order($id: ID!, $token: String!) {
  public { order { byToken(orderId: $id, accessToken: $token) {
    reservation { status expiresAt pollAfterSeconds }
    payment { allowed reason expiresAt }
  } } }
}
```

- Start a payment only while `payment.allowed` is true.
- After the payment cmssy sends `commit`. Until it is confirmed, shipping answers
  `STOCK_NOT_CONFIRMED` and a refund `STOCK_NOT_TAKEN`.
- `order.receiveReturn` sends one `restock` with the units that can be sold again. A refund moves no
  stock.
- Money that arrives after the deadline is kept. cmssy reserves the units again by itself.

### 9. Follow changes

Webhooks tell you sooner, the change feed tells you everything. [`src/changes.ts`](./src/changes.ts):

1. Take `changes.cursor` **first**, then read the objects through their lists.
2. Read `changes.list(after:)`, read each named object again, save it together with `nextCursor`.
3. On `RESYNC_REQUIRED` go back to step 1. The cursor is too old, the feed started over, or your key
   may read more than before.

## With the SDK

[`src/cmssy.ts`](./src/cmssy.ts) lists what the connector asks of cmssy and does it over plain HTTP.
[`src/cmssy-sdk.ts`](./src/cmssy-sdk.ts) does the same with `@cmssy/core/commerce`: types from the
schema, checked signatures, repeated reads and writes that are sent once. The rest of the connector
does not know which one it has.

Set `CMSSY_CLIENT=sdk` in `.env` to run with it. `pnpm run acceptance:sdk` proves that both behave the
same.

## Rules that hold everywhere

**Amounts** are whole numbers in minor units: `1230` is 12.30 in USD, `1230` is 1230 in JPY.

**Signatures.** `x-cmssy-signature` is `t=<milliseconds>,v1=<hex>`, where `v1` is the HMAC-SHA256 of
`<t>.<raw body>`. Two `v1` values mean that the secret is being rotated; accept either. Check the raw
bytes before parsing and refuse anything older than five minutes.

**Duplicates.** A webhook can arrive twice and out of order. Use the command `key`, the change `id`
and the `version`, which grows for the same `type`, `objectId` and `variantId`.

**Delivery.** Any answer but 2xx is tried again, 8 attempts in all. Then the event is gone, and
`openExternalOperations` and the change feed are how you find what it said.

**Errors** come as `errors[0].extensions.code`, mostly with HTTP 200. Many carry a `reason`.

| Code | What to do |
| --- | --- |
| No answer, timeout, 5xx | The write may have happened. Repeat it with the same key and the same input, or read the result |
| `TOO_MANY_REQUESTS`, HTTP 429 | Wait for `Retry-After` |
| `CONFLICT`, `VERSION_CONFLICT` | Read the current state and decide again. Do not repeat blindly |
| `BAD_USER_INPUT`, `FORBIDDEN`, `NOT_FOUND`, `UNAUTHENTICATED` | Repeating does not help |

**Retries.** Reads can always be repeated. Repeat a write only when it has a key: `idempotencyKey`,
`key`, `saleId` or `sourceVersion`. Never make up a new key after a timeout.

**Limits.** Lists return up to 100 objects a page. A workspace writes up to 3000 records a minute. One address may read orders 20 times and check out
10 times a minute in a shop, so follow `pollAfterSeconds`.

**Versions.** Fields are added without notice, so ignore what you do not know, also new enum values.
A field that is going away is marked `@deprecated` first. The command contract has its own number:
announce it with `inventory.announceConnector(version:, contract:)`. Announcing another version stops
the checkout until the connector passes a new test run.

## What your ERP must guarantee

The checkout sells external stock only after a test run (`pnpm run qualify`) has seen all of this:

- a basket is held whole or not at all,
- two buyers cannot hold the last unit,
- a repeated key has one effect and one answer,
- a hold ends at its deadline by itself,
- a sold unit is never freed by a late `release`,
- a return puts back only its own units.

The operator confirms one thing no test can see: **every channel takes its units from this ERP**.

### If your system cannot hold stock atomically

Do not imitate a hold with "read, then write". Two channels will sell the last unit. Instead:

- set a quantity aside in the ERP for the shop and keep it as cmssy's own stock, or
- take inquiries instead of orders and confirm them by hand.

### What stays outside one transaction

cmssy, your ERP and the payment provider share no transaction. Between them a state can be unknown for
a while: `UNKNOWN` means "asked, no answer yet". Nothing is shipped and no second hold is made until
the answer arrives. Never place the order again to get past it.

## Tests

```bash
pnpm test                # the parts, without a server
pnpm run check:schema    # every operation here and in src/ against the schema
pnpm run acceptance      # the whole story against a local cmssy
pnpm run acceptance:sdk  # the same story through @cmssy/core
```

`acceptance` creates its own accounts and shops, so it runs only against a local backend. Two
settings on that backend let it move the clock instead of waiting 48 hours:

```bash
export CLOCK_FILE=/tmp/cmssy-clock CRON_SECRET=local EXTERNAL_COMMERCE=on
node --import /path/to/commerce-connector/test/acceptance/clock.mjs --import tsx src/index.ts
```

Start the test with the same `CLOCK_FILE` and `CRON_SECRET`, and `CMSSY_BASE_URL` of the backend.
`check:schema` reads the schema files named by `CMSSY_SCHEMA` (Admin API) and `CMSSY_DELIVERY_SCHEMA`
(store API).

It covers: two channels and one last unit, reports of `reserve` and `commit` that never left, answers
to them that were lost after cmssy had saved the result, restarts, a single deduction, no shipment or
refund before the stock is confirmed, a cancellation before the hold is confirmed, a payment after the
deadline, a partial return, two shops side by side, a marketplace import, 48 hours without the
connector, also with a paid order in between, and a lost cursor.
