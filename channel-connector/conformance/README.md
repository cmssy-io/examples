# Conformance scenarios

The 24 provider scenarios run the real connector between a strict model of Cmssy and a marketplace provider, break one thing at a time, and then count what actually happened on both sides. They are meant to be reused: keep the scenarios, swap the provider.

```sh
cd channel-connector
npm run conformance
```

Node.js 22.12+, no dependencies, no network, no credentials. Each scenario works in its own temporary directory and removes it.

Six additional [process recovery cases](recovery.test.mjs) fork the connector with a local marketplace and a shared Cmssy model. The real process and on-disk journal exercise locking and SIGKILL recovery. The seller, listing commands and delayed sale are simulated. See [the separate Sandbox run](https://github.com/cmssy-io/connectors/blob/main/allegro-connector/SANDBOX.md).

## What a pass means

The connector under test is `createConnector` with its real journal on disk. Around it:

- **Cmssy** is `cmssy-model.mjs`, a model of the listing and sale rules an integration meets: assignment and scopes, the 300-second lease, one report per claim, idempotent replays, offer bindings in time, sale attribution by offer key and sale time. It answers the way `@cmssy/core/commerce` does. A claim returns the decoded payload `{ usable, operation, contractVersion, fields, offer, price, stock }`, never the raw JSON. `announceCapabilities` takes the input itself. A sale line carries `offerSource` only when the call asks with `offerSource: true`.
- **The marketplace** is the provider you pass in. The scenarios never look inside it. They read it the way the connector does: `offers`, `offer` and `result(key)`.

Every scenario compares `effects()` with a literal:

```js
{ attempts: ["CREATE", "QUANTITY"], marketplace: { CREATE: 1, QUANTITY: 1 }, cmssy: { claimed: 2, succeeded: 2 } }
```

`attempts` records every connector write sent to the provider, even one refused or deduplicated. `marketplace` counts the request keys the provider holds a result for, by action. `cmssy` counts what Cmssy made durable: claims, settlements, stored sales and stock draws. Seller edits and purchases made by the test are separate. Cmssy effects cover the whole workspace, including both integrations in the takeover scenario.

A pass does **not** mean the connector works against a Cmssy server. The model is not the backend and nothing here opens a connection. Category and schema refresh, offer import and channel assignment history need separate server tests. The sale scenarios use millisecond precision. Rounding the early sale down to seconds would make its attribution ambiguous because its offer ends during the same second. Run the connector against a test workspace before you rely on it.

## Scenarios

| Scenario | Fault | Must hold |
| --- | --- | --- |
| Provider key replay | same CREATE sent twice directly | One offer and the original ID |
| Seller changes the price after approval | Cmssy observed 49 PLN and approved 52 PLN, seller sets 51 PLN | `PRICE_CONFLICT`, no connector price write, seller keeps 51 PLN |
| Republish after END | previous quantity still fresh | New binding requires its own reading |
| Shared integration | another seller added after revocation | No restored access |
| Suspended connector | restart during a pause before apply | Old connector cannot write |
| Write accepted, then the process is killed or the answer is lost | after `marketplace.apply` | One offer, one settlement with the first lease, the price read back |
| Report answer lost | after `reportCommand` | The repeat is identical, one quantity write, Cmssy holds the quantity and version read back |
| Payload `UNSUPPORTED_OPERATION`, `UNSUPPORTED_VERSION` or `INVALID_PAYLOAD` | `usable: false` | No write, the command is reported `REJECTED` |
| Command settled between scan and claim | before `claimCommand` | No write for it, the next command still runs |
| Account reassigned | between two runs | The next command is claimed under revision 2 |
| Reassigned, scope revoked or lease expired during the write | after `marketplace.apply` | One offer, no success, no second claim, the command is in `needsOperator` |
| Crash, then the lease runs out | after `claimCommand`, before `marketplace.apply` | No write at all, no second claim, `needsOperator` |
| Permission revoked before restart | process killed just after persisting the claim | No write despite a live lease |
| Takeover by another integration | after `marketplace.apply` | Each integration writes and claims only its own command |
| Late sale, two offers with one SKU, one already ended | answer of `sales.import` lost, import repeated | The sale matches its own offer at the time it was sold, one stock draw per sale from the shared SKU |
| Two sellers with one integration key | seller and configured account differ | Stop before import |
| Sale between Cmssy's reading and the quantity write | none | The write is refused, the sold unit does not come back |
| Two workspaces, one seller account, same command ID | none | Two offers, one per workspace |

## Replace the provider

Write a module that exports `openProvider` and `category`, then point the suite at it:

```sh
CONFORMANCE_PROVIDER=./my-provider.mjs npm run conformance
```

```js
export function openProvider({ dir, scope, clock }) {
  return {
    identity: () => ({ marketplace, account, namespace }),
    categories: async () => [],
    schema: async (categoryId) => null,
    offer: async (offerId) => ({ id, quantity, version, price: { amountMinor, currency } }),
    offers: async ({ after, limit }) => ({ items, next }),
    result: async (key) => firstResultOf(key) ?? null,
    sale: async (saleId) => sale,
    sales: async () => [sale],
    apply: async (key, action) => ({ externalOfferId, namespace }),
    buy: async (offerId, quantity) => sale,
  };
}

export const category = { categoryId, schemaVersion, values };
```

- `apply(key, action)` returns the first result for a repeated key and `result(key)` returns it later. Without that the first scenario fails.
- A `QUANTITY` action carries `ifVersion` and must be refused when the offer has another version.
- A `PRICE` action from a command carries `observed`, `{ amountMinor, currency }` or `null`. Skip the write when the offer already shows the target. Refuse with `PRICE_CONFLICT` when `observed` is set and the offer shows another price or currency. A seller edit made by the suite carries no `observed`.
- A refusal is the connector's `MarketplaceError`. Any other error means the outcome is unknown.
- `buy` is the only test hook. It sells units at the time `clock()` shows and returns a sale with `id`, `offerId`, `quantity`, `unitPrice`, `currency`, `taxRate`, `title`, `sku` and `soldAt`.
- `clock` returns a `Date`. The suite moves it by hand, so a provider that takes time from anywhere else breaks the lease and sale scenarios.
- `category` is a category your provider accepts, with the field values an offer needs. The scenarios publish priced offers with it. An independent seller edit uses a `PRICE` action to change the price before a readback.
- `openProvider` is called once per tenant. One scenario hands the same provider to two workspaces.

The provider needs no fault support. The harness wraps `apply` and every Cmssy call itself.

## Reuse the scenarios elsewhere

```js
import { defineConformance } from "./conformance/index.mjs";

defineConformance({ createConnector, openJournal, readConfig, openProvider, category });
```

`createConnector`, `openJournal` and `readConfig` are the exports of `src/index.mjs`. `defineConformance` registers the suite with `node:test`.

To write a scenario of your own, use `openWorld(adapter, t)`:

```js
const world = openWorld(adapter, t);
const shop = world.tenant({ workspace: 1, account: 1, integration: 1 });
const run = shop.start({ "marketplace.apply:after": (action, run) => run.kill() });
```

- `shop.start(faults)` boots a connector on the tenant's journal. Calling it again is a restart. `faults` maps a point to a handler: `cmssy.<operation>:before`, `cmssy.<operation>:after`, `cmssy.sales.import:after`, `marketplace.apply:before`, `marketplace.apply:after`, `journal.put:after` (synchronous).
- A handler may throw `lostAnswer()`, call `run.kill()`, move the clock with `world.advance(ms)`, or act as the operator: `shop.reassign()`, `shop.revoke(scope)`, `shop.reconcile(commandId, applied)`.
- After `run.kill()` every call of that connector throws, so nothing it does later reaches Cmssy, the marketplace or the journal.
- `shop.list`, `shop.submit` queue work. `shop.command`, `shop.listing`, `shop.sale`, `shop.sent(point)`, `shop.offers()` and `shop.effects()` read the result.
