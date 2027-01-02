# Storefront integrations

Start with the four [storefront settings](README.md#environment).

## Stripe configuration

Three more turn on card payment with Stripe Checkout, and only all three together do: with one or
two of them set the shop stays on the invoice flow, so a buyer can never pay on Stripe while the
webhook has no secret or no token to record the payment with. Without them checkout places the
order and the confirmation page shows its payment status. Agree invoice terms separately.

| Variable                | Where to find it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`     | `sk_test_...` from the Stripe dashboard, Developers -> API keys, test mode                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` of a webhook endpoint at `<origin>/api/stripe/webhook` subscribed to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `refund.created` and `refund.updated`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `CMSSY_API_TOKEN`       | `cs_...` from cmssy dashboard -> Settings -> API tokens, created by a member whose role can manage orders; the token acts as that member. Server-only. Cart, checkout, order and member-auth calls also send it with the shopper's address, so cmssy's per-address limits count each shopper rather than this server; without it every shopper shares the server's budget. The address is the first `x-forwarded-for` hop, else `x-real-ip`, so deploy behind a proxy that overwrites both with the connecting address (Vercel does); behind one that passes a client's value through, a shopper can pick the address cmssy counts them under. |

### Paying an order with Stripe

cmssy is the order record and never holds a payment key. The storefront does the paying and
reports back:

1. `checkoutAction` places the order through `cart.checkout` - the order exists, unpaid, before any
   money moves. With all three settings present it then opens a Stripe Checkout Session for the order's
   total, with the cmssy order id in the session metadata, and the browser is sent to Stripe.
2. Stripe calls `POST /api/stripe/webhook`. The route verifies the signature with
   `STRIPE_WEBHOOK_SECRET`, reads the order id back out of the session, and records the payment on
   the order with the admin mutation `order.recordPayment`, authenticated with `CMSSY_API_TOKEN`.
   The mutation is idempotent on the payment reference, so a retried webhook records nothing twice.
3. Both guest and member pages read `paymentStatus` from cmssy. The Stripe return flag
   `paid=1` offers a status check while the payment is unconfirmed. The check removes the
   flag. "Pay now" is available only for an unpaid or partially paid order with an outstanding
   balance, no cancellation and permission to pay from the API. Orders with external
   reservations require an authorization and capture flow. This shop does not
   offer standard Stripe retries for them. After a refund, the storefront stops offering
   checkout and rejects new payment requests. This does not revoke a Stripe
   session already handed to a buyer. Before returning a Stripe URL, the shop
   rereads the order and requests expiry if it is no longer payable as quoted.
   Lost access withholds the link without revoking a shared session. The shop
   chooses one idempotency key before creating a session, using the most recent
   expired session for this order if present. It checks the current session status
   before returning the URL. A stale replay requires a fresh attempt.
   A later change can still race with payment. Expire outstanding sessions before refunding and
   reconcile any payment already in progress. "Pay now" reuses the
   order's open Checkout Session when one exists (looked up among the buyer's open sessions, by
   `customer_details.email`), expires it when the balance changed, and creates the new one under an
   idempotency key for that order, amount and the session it supersedes. A concurrent create in another locale trips Stripe's idempotency check and
   falls back to the session the first request made. Before the browser leaves for Stripe, the
   confirmation URL is pushed onto the history, so Back from Stripe lands on the order, not on an
   empty cart.

What cmssy refuses, the webhook does not retry: a canceled order, an amount above the balance or an
unknown order come back from `recordPayment` as a GraphQL error with `BAD_USER_INPUT` or
`NOT_FOUND`, which the route answers with 200 and `handled: false`, logged. Anything else - a
revoked token, a role without `orders:manage`, a write conflict, a transport failure - is a 500,
which is what makes Stripe try again. The amount recorded is the one in the order's currency:
`currency_conversion.amount_total` when Stripe presented the buyer another currency, `amount_total`
otherwise. `recordPayment` lives in the admin schema, outside the delivery codegen this app types
its other operations against, so `services/payments.ts` carries that one mutation by hand.

#### Refunds, either way

A refund can start on either side, and each side learns of the other's:

- **Refunded in the Stripe Dashboard.** `refund.created` and `refund.updated` reach the same Stripe
  webhook. Once the refund has `succeeded`, the route reads the order id from its PaymentIntent and
  records it with `order.refund`, the Stripe refund id as the reference - cmssy ignores a reference
  it already holds, so both events and every retry record it once. The route then tags the Stripe
  refund `recordedIn: cmssy`: that is how a refund that fails after it settled stays counted, and
  the update event the tag itself fires is skipped.
- **Refunded in cmssy** (the order's Refund button, or `refund_order` over MCP). cmssy sends
  `order.refunded` or `order.partially_refunded`; `services/refunds.ts` reads the order's payments
  and refunds on Stripe what cmssy has refunded beyond the Stripe refunds already pending,
  settled or known to cmssy, reading every page of the list. The refund carries `origin: cmssy`
  in its metadata, so the Stripe webhook that follows does not record it a second time. The idempotency key names the PaymentIntent and the amount
  Stripe already held, so two refund events racing each other cannot both refund the same money:
  the second trips Stripe's idempotency check, answers 500, and on cmssy's retry finds the first
  refund and refunds only what is still owed.

A `succeeded` refund event can be stale, because Stripe can fail a refund after reporting success
([Stripe refund test cases](https://docs.stripe.com/testing#refunds)) and old events can arrive
late. For an untagged `succeeded` refund in the order's currency, the route fetches the refund's
latest status and tags from Stripe before it checks the order's payment or sends `order.refund`.
It skips the event when the refund is no longer `succeeded` or now carries `origin: cmssy` or
`recordedIn: cmssy`. If the fetch fails, the route answers 500 and Stripe delivers again.

A refund can also arrive before its payment. When the order does not yet hold a `stripe` payment
with that PaymentIntent id, the route answers 500 with `Refund not recorded`, sends no
`order.refund` and leaves the refund untagged, so a later delivery can record it. A cmssy refusal
for an order that holds the payment still answers 200 with `handled: false`. When the payment
lands before the refund, `order.paid` can start shipping for a purchase that is already refunded,
so shops that book carriers automatically should review the order's existing labels.

If Stripe stops retrying, replay the original events by hand with Resend in the Stripe Dashboard
while it is offered ([Stripe manual retries](https://docs.stripe.com/webhooks#manual-retries)).
Never create a new charge or refund.

1. Hold automatic fulfillment for the order and check for labels already bought.
2. Before resending anything, confirm on Stripe that the refund is still `succeeded` and that its
   PaymentIntent succeeded for this order. If the refund failed or was canceled, stop.
3. Stop and resolve by hand if the order holds that PaymentIntent id under another provider, if
   cmssy refused the payment, or if the amount, currency or totals do not match Stripe.
4. If the order lacks the Stripe payment, resend the original `checkout.session.completed` with
   `payment_status` `paid`, or `checkout.session.async_payment_succeeded` for a delayed method.
   If the payment still does not appear, stop.
5. Resend the original `refund.created` or `refund.updated` whose refund is `succeeded`. If the
   order already shows that refund id, do so only when the Stripe refund lacks `recordedIn: cmssy`.
6. Check that the order shows the refund once and its totals match Stripe, recheck labels, then
   resume fulfillment.

An order paid any other way than Stripe - a wire recorded by hand, say - is left alone: cmssy
records the refund, and the money goes back however it came. So is an order the buyer paid in
another currency than the order's (Stripe Adaptive Pricing): Stripe refunds in the currency charged,
cmssy counts in the order's, and turning one into the other is a decision, not arithmetic - the
route logs it for a person to settle. A refund Stripe refuses (more than the charge holds) is
logged and not retried. A refund cmssy started that then fails on Stripe stays counted as sent, so
the next refund event does not quietly send that money again; the failure is logged for a person.
The same goes for a Dashboard refund that fails after it settled: cmssy keeps counting it, and the
warning says so.

Locally, `stripe listen --forward-to localhost:3000/api/stripe/webhook` prints the webhook secret to
use. Test cards: `4242 4242 4242 4242`, any future date, any CVC.

## Shipping a paid order with Shippo

cmssy holds no carrier account either. It sends `order.paid` to a workspace webhook; this app books
the parcel with the carrier and writes the tracking number back as a shipment on the order, so the
buyer's order page shows it.

| Variable                                           | What it is                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CMSSY_WEBHOOK_SECRET`                             | signing secret of a cmssy webhook at `<origin>/api/cmssy/webhook` subscribed to `order.paid`, `shipment.label_requested`, `order.refunded` and `order.partially_refunded` (Settings -> Webhooks), and for order emails to `order.created`, `order.canceled`, `shipment.created` and `shipment.updated` |
| `SHIPPO_API_TOKEN`                                 | Shippo API token (Settings -> API). A `shippo_test_` token buys free test labels on Shippo's own carrier accounts; DHL Express needs "Activate Account" under Settings -> Carriers first                                                                                                               |
| `SHIPPO_ADDRESS_FROM_US`, `SHIPPO_ADDRESS_FROM_DE` | `object_id` of a Shippo address for each warehouse, created once with `POST /addresses`. A warehouse without one is off                                                                                                                                                                                |
| `SHIPPO_CUSTOMS_SIGNER`                            | the name that certifies the customs declaration on parcels leaving the EU or the US; without it those parcels are refused                                                                                                                                                                              |
| `SHIPPO_WEBHOOK_TOKEN`                             | a random string. In Shippo (Settings -> Webhooks) point `track_updated` and `transaction_created` at `<origin>/api/shippo/webhook?token=<it>`; without it the route answers 503                                                                                                                        |

`CMSSY_API_TOKEN` from the Stripe section is needed too: it reads the order and records the parcel.
Without them shipping is simply off, and orders are left for a person to ship.

## Member account emails

This example sends member account emails itself, so it leaves cmssy's own account emails off on the
account model. (Turn them on and cmssy emails the verification, password-reset and login-change links
itself; the webhook events below still go out.) Order, shipping and form emails are always the app's job.
When a member registers, asks for a password reset or asks
to change their login, cmssy issues a single-use token and sends it to `/api/cmssy/webhook` as
`account.verification_requested`, `account.password_reset_requested` or
`account.login_change_requested`. The route builds the link on this site's own origin
(`/verify-email?token=`, `/reset-password?token=`, `/confirm-login-change?token=`) and hands
`{ to, subject, text, html, link, event }` to the sender in `lib/account-mail.ts`. A login change is
mailed to the new login, which is how it proves the member owns it.

| Variable                      | What it is                                                                                                                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CMSSY_WEBHOOK_SECRET`        | the same cmssy webhook as above, also subscribed to the three `account.*` events. Account events need no `CMSSY_API_TOKEN`                                                                                                                  |
| `NEXT_PUBLIC_SITE_URL`        | the origin the links point at                                                                                                                                                                                                               |
| `RESEND_API_KEY`, `MAIL_FROM` | optional, see [Order emails with Resend](#order-emails-with-resend). With both set, account mails go out through Resend                                                                                                                     |
| `ACCOUNT_MAIL_WEBHOOK_URL`    | optional, used when Resend is not set. Each mail is POSTed there as JSON for your mail provider (or a Zapier/Make hook) to send. Unset, the mail is only logged with `console.info("account mail", ...)` - enough to click the link locally |

A sender that fails answers 500, so cmssy retries the delivery. To send from code instead, return
your own `AccountMailSender` from `accountMailSender()`.

## Order emails with Resend

The order mails come from the same webhook, sent by this app through [Resend](https://resend.com):

| cmssy event                                                                              | Mail                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `order.created`                                                                          | confirmation: order number, lines, subtotal, discount, shipping and total as net, VAT and gross, and the legal note with the buyer's VAT id when the order is reverse charge |
| `shipment.created` with a tracking number, or `shipment.updated` from `pending` with one | shipped: carrier, tracking number and tracking link                                                                                                                          |
| `order.canceled`                                                                         | canceled                                                                                                                                                                     |

The webhook carries no order number and no lines, so the route reads the order back with
`CMSSY_API_TOKEN` before it writes the mail. Later parcel updates (in transit, delivered) send
nothing.

Every mail, order and account alike, shares one email-safe layout in `lib/mail-layout.ts`: a
table-based 600px card with inline styles only, a hidden preheader, the shop's name or logo on
top and a footer saying why the mail was sent. The shop is named from the site config in cmssy -
Branding -> brand name, then the site name in the default language, with the logo from Branding
when one is set - and from the display name of `MAIL_FROM` only when cmssy cannot be read. A
member's confirmation links to `/order/<id>` on the site; a guest's has no link, since their order
page needs the one-time token returned only at checkout.

| Variable          | What it is                                                                                                                                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RESEND_API_KEY`  | `re_...` from resend.com -> API Keys, with sending access to the domain of `MAIL_FROM`                                                                                                                                                          |
| `MAIL_FROM`       | the sender, e.g. `MACHTEC demo shop <shop@demo.cmssy.com>`, on a domain verified in Resend                                                                                                                                                      |
| `MAIL_ALLOWLIST`  | optional, comma-separated addresses or `@domain` entries. Set, only matching recipients get mail and the rest are logged and skipped - for a demo whose customers are made up. `@example.com` matches `a@example.com`, not `a@mail.example.com` |
| `CMSSY_API_TOKEN` | the token above; order mails answer 503 without it                                                                                                                                                                                              |

cmssy retries a delivery that fails, so every mail is sent with Resend's `Idempotency-Key` set to
`<event>/<delivery id>`. A retry carries the same delivery id, and Resend answers it with the mail
it already sent instead of a second one (it keeps keys for 24 hours; cmssy's last retry comes
about 27 hours after the first attempt, but only a delivery that failed every time in between gets
that far). A redelivery started by hand from the dashboard gets a new id and sends again. Without
`RESEND_API_KEY` and `MAIL_FROM` order mails are skipped with a log line and account mails keep
the behaviour above.

Which carrier ships an order is decided by the shipping method the buyer chose and the destination
country, in `SHIPPING_ROUTES` in `lib/shipping.ts`:

| Shipping method id         | Destination                 | Carrier                                                     |
| -------------------------- | --------------------------- | ----------------------------------------------------------- |
| `us-ground`, `us-priority` | US                          | USPS Ground Advantage, Priority Mail, from the US warehouse |
| `dhl-express`              | Nordics, UK, much of the EU | DHL Express Worldwide, from the US warehouse                |
| `nordic-letter`            | NO, SE, DK, FI              | Deutsche Post Maxibrief Plus, from the German warehouse     |

Anything else - pickup, pallets, a courier to another country - is left alone. A parcel is booked as
one box of the route's size: `DEFAULT_PARCEL` (5 kg, 40 x 30 x 20 cm), or `SMALL_PARCEL` (1.5 kg,
30 x 20 x 10 cm) for the letter service. The webhook carries no weights, and a real shop would size
it from its own product data.

Shippo picks no carrier on its own here: the route names the service level, the app asks Shippo for
rates and buys exactly that one, and an order the service cannot take (no rate offered) is refused.
A parcel leaving the EU or the US carries a customs declaration built from the order lines, with
the parcel weight spread over the units. The shipment is recorded under the real carrier - USPS,
DHL Express, Deutsche Post - with the Shippo transaction id in its note.

No label is bought before the parcel is claimed. The route reads the order back from the admin API
and calls `createShipment` with an `idempotencyKey` (`<provider>:<order id>:<carrier>`) and a note
carrying a random claim token. cmssy keeps at most one shipment per key, so of two deliveries of the
same webhook only one finds its own token on the parcel and books; the other answers 503 with
`Retry-After: 60`. A redelivery then finds the claimed parcel and acts on it:

| The claimed parcel                                                       | What the route does                                                                                                           |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| has a tracking number                                                    | nothing - already shipped                                                                                                     |
| notes a Shippo transaction id                                            | asks Shippo for the tracking number and fills it in (a label Shippo queued gets it a few seconds later)                       |
| notes that the carrier did not make the booking (it answered 5xx or 429) | books again on the same parcel                                                                                                |
| is still a bare claim younger than two minutes                           | 503 - another delivery is booking it                                                                                          |
| is a bare claim older than that                                          | marks it `exception` for a person: the booking may or may not exist at the carrier, and buying again could pay for two labels |
| is `exception`                                                           | nothing - it waits for a person (see below)                                                                                   |

A carrier refusing the booking (a bad postcode, a street without a building number, no rate for the
service) marks the parcel `exception` with the reason and is answered 200 with `handled: false` - a
retry would be refused the same way. A carrier outage is noted on the parcel and answered 500, and
cmssy tries again. A parcel of that carrier recorded by hand, without the key, is left alone.

When the carrier refuses a booking, a person fixes the order (the address, usually) and presses **Retry label purchase** on the parcel in the admin. cmssy sends `shipment.label_requested`; the app claims the next attempt under the key with `:2`, `:3`... appended and books it - only when the event names the latest attempt and that attempt is `canceled`, so a redelivered request never starts a second one, and never when a parcel of that carrier was recorded by hand. cmssy marks the refused parcel `canceled`; it stays on the order as its record. Only one delivery wins each attempt's key, so a double press or a redelivery buys one label.

Each bought label's PDF is recorded on the parcel as `labelUrl`; the admin shows **Print label** for it.

## Following the parcel

Once a label has a tracking number the app registers it with Shippo (`POST /tracks`) under the
attempt's key, and stamps the same key on the label itself. Shippo then calls
`/api/shippo/webhook`, authenticated by the `token` in its URL, and the app writes what it says on
the parcel the key names:

| Shippo sends                                               | The parcel                                                                                                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `track_updated` `PRE_TRANSIT`                              | `pending`                                                                                                                                         |
| `track_updated` `TRANSIT`                                  | `in_transit`; `out_for_delivery` for that substatus; `exception` when the carrier needs action (a bad address)                                    |
| `track_updated` `DELIVERED` / `RETURNED` / `FAILURE`       | `delivered` / `returned` / `exception`                                                                                                            |
| `track_updated` `UNKNOWN`                                  | unchanged                                                                                                                                         |
| `transaction_created` for a parcel with no tracking number | gets the label, tracking number and `pending` - the label whose booking answer was lost, so a parcel flagged _outcome unknown_ recovers by itself |
| `transaction_created` for a `canceled` attempt             | a note to refund that label in Shippo - two labels were bought                                                                                    |

The carrier's own wording lands in the parcel's history. A parcel never moves back (a late
`TRANSIT` after `DELIVERED` is ignored), and a canceled one is left alone. Each write carries the
parcel's `updatedAt` as the app read it (`expectedUpdatedAt`): when two deliveries race, cmssy
refuses the later one with `VERSION_CONFLICT`, the route answers 500, and Shippo's retry reads the
parcel again.

With a `shippo_test_` token the app registers no tracking: Shippo's test mode tracks only its own
`shippo` test numbers and replaces their metadata, so no update could find a parcel. cmssy sends
`shipment.updated` for each change, so a mail to the buyer can hang off it.

The claim leaves the order unfulfilled; it becomes fulfilled when the parcel gets its tracking number, so a refused label leaves it in the admin's Shipping problem queue still to pack.
