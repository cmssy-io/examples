# Listing lifecycle evidence - CMS-2756

Run on 2026-12-28 with one Allegro Sandbox seller, a separate Sandbox buyer and an isolated local Cmssy API. No real money or production workspace. Aliases below are run-specific HMACs of operation or command IDs. No buyer, order, account or offer IDs are included.

## Live Sandbox and local Cmssy

| Step | Operation alias | Observation |
| --- | --- | --- |
| Activate A | `fece4d059c9ea982` | Sandbox accepted the offer. The first marker search returned zero, a later search one. Two import passes produced one listing at PLN 49. |
| Publish B | `808f9955954ade8e` | Same SKU, PLN 59. One POST, HTTP 202. One B after restart. |
| Change B price | `9aa17c3b0597c9b4` | PLN 59 to PLN 58. A stayed at PLN 49. |
| Purchase two B units, cash on delivery | `329143f3919b6aa7` | One MATCHED sale attributed to B after two imports. Shared inventory 10 to 8. Allegro reduced B, a stock command reduced A. |
| Cancel and repeat cancellation | `2fa55c64a129e132` and `7d1f1fbcb252b081` | Local stock returned once to 10. Separate approved SHARED stock commands restored A and B to 10. Legacy quantity writes were disabled. |
| End A and B | `428642afc9dee5bc` and `2d1b42c6ac684c1c` | Both returned 202 with Retry-After 120 seconds. After the wait both operations returned 303 and both offers read ENDED. |

Active offers went from 12 to 14 and back to 12. The two ended offers remained visible in seller history. An operator used the verified ending events and their effective times to resolve the two UNKNOWN commands. Both decisions read back SUCCEEDED. Final local queries found two listings, one sale still assigned to B, seven successful commands with one attempt each and no outstanding warnings. The second Cmssy account had zero listings, commands and sales.

The purchase used the development adapter and a local checkout mapper. After review we repeated readback and diagnostics with the revised adapter. We did not repeat the purchase or enable automatic stock increases. The local API result does not establish public API availability.

## Injected faults and offline checks

The Sandbox accepted B before the harness deliberately exited without handing the response to the adapter. A replacement process recovered by marker using the same journal. The exit was injected. The accepted publication and the subsequent seller reads were real.

The [recovery suite](../channel-connector/conformance/recovery.test.mjs) exercises actual process death against local models. It covers concurrent ownership, interruption before and after a marketplace write, losing the sale response, late attribution after ending an offer and a wrong seller. The second seller is simulated. The suite records calls by destination account as well as by process.

Run these from the repository root without credentials.

```sh
(cd allegro-connector && npm test)
(cd channel-connector && npm test)
```

See [Sandbox setup](CHANNEL.md) for a separate, opt-in live run.

## Price updates under concurrent edits (CMS-2821)

On 2026-12-30 a disposable Sandbox offer read 100 PLN without an ETag. A separate edit
set 150 PLN. A PATCH for 95 PLN carrying a deliberately nonmatching If-Match returned
HTTP 200 and a read confirmed 95 PLN. Keep unattended price updates disabled for this
adapter. A read immediately before PATCH cannot protect an edit made between the calls.

With the comparison guard, a stale observation of 100 PLN against the live 95 PLN
produced PRICE_CONFLICT without a PATCH. An unchanged target also sent no PATCH.
A confirmed update back to 100 PLN and a replay sent one PATCH in total.
After ending the test offer the same 12 offer IDs were active as before.
