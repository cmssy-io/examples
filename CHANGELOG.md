# Changelog

The storefronts in this repository are templates: a shop starts as a copy, so a later fix here does
not reach it. Run this in your shop's git repository to see every change it does not have:

```bash
npx @cmssy/cli@latest template
```

This file explains the changes a running shop should not skip.

**Money** marks a fix in code that handles prices, tax, the cart, payments, refunds or delivery. The
entry says what went wrong, so you can tell whether your shop is affected. `cmssy template` prints it
next to the change.

**Adding an entry:** a pull request that fixes such code adds it here, newest first, as
`- **Money** [#N](link to the pull request) what went wrong`. Indent the next lines by two spaces.
The command reads this format.

## 2027-01-02

- **Money** [#205](https://github.com/cmssy-io/examples/pull/205)
  `next-storefront` could lose a Stripe Dashboard refund whose webhook arrived before cmssy had
  recorded the payment. A refusal from cmssy was answered 200, so Stripe did not retry and the
  order kept showing the money as paid. The webhook now answers 500 for a succeeded, untagged
  Stripe refund on a known order in the same currency until the order holds the Stripe payment
  with the refund's PaymentIntent id, so a Stripe retry can record it. If the retries run out,
  follow the manual replay in `next-storefront/integrations.md`.

## 2026-12-27

- **Money** [#168](https://github.com/cmssy-io/examples/pull/168)
  `astro-storefront` and `remix-storefront`: a buyer could place an order at a total they had not
  seen. When a price changed, cmssy refused the first try, but the cart kept showing the old total
  and the next try went through at the new one. A total that changed in another way, such as in a
  second tab, was not checked at all. Checkout now sends the total on the screen, as
  `next-storefront` does, and a refused order shows the new one.
- **Money** [#166](https://github.com/cmssy-io/examples/pull/166)
  `astro-storefront` and `remix-storefront`: a workspace whose shipping methods are all limited to
  countries showed no delivery method in the cart, so no order could be placed. The checkout form
  never gave the cart the delivery address. `next-storefront` has had this since
  [#83](https://github.com/cmssy-io/examples/pull/83). The two shops also send cart changes one at
  a time now, so a slow answer no longer puts an older cart back on the screen.

## 2026-12-26

- **Money** [#163](https://github.com/cmssy-io/examples/pull/163)
  All three storefronts printed some amounts wrong in a currency without two decimals. Astro and
  Remix showed an order of ¥1,000 as ¥10. Next showed HUF 4,900 as HUF 490,000, and a catalogue
  price of ¥1,000 as ¥100,000. `next-storefront` also charged 1/100 of the price through Stripe in
  ISK and UGX, because Stripe counts these two in hundredths and cmssy does not. Refunds in them
  were off the same way.

## 2026-12-21

- **Money** [#154](https://github.com/cmssy-io/examples/pull/154)
  All three storefronts: a cart write that failed with a timeout or a 503 was sent again by
  itself, so the same product could be added twice. `@cmssy/core` 20.1.1 sends it once.

## 2026-12-14

- **Money** [#142](https://github.com/cmssy-io/examples/pull/142)
  `next-storefront`: an editor who opened a draft preview could change the cart, place an order
  and pay for it.

## 2026-10-23

- **Money** [#119](https://github.com/cmssy-io/examples/pull/119)
  `next-storefront`: a cart line whose product was unpublished or deleted kept its quantity field,
  and checkout failed without saying which line to remove.
- **Money** [#106](https://github.com/cmssy-io/examples/pull/106)
  `next-storefront`: a sales channel with its own currency showed prices in the workspace's
  default currency. A product with no price in the channel's currency was listed at its
  default-currency price.
- **Money** [#105](https://github.com/cmssy-io/examples/pull/105)
  `next-storefront`: when a price changed between the cart and the checkout, cmssy refused the
  order with `CART_REPRICED` and the cart did not say why. It now shows the new total to confirm.
- **Money** [#104](https://github.com/cmssy-io/examples/pull/104)
  `next-storefront`: a cart without VAT (export, reverse charge or exempt) still said "incl. VAT"
  at its prices and total.

## 2026-10-22

- **Money** [#103](https://github.com/cmssy-io/examples/pull/103)
  `next-storefront`: an export order charged no VAT, but the cart, the receipt and the order mail
  did not print the legal note that explains it.
- **Money** [#102](https://github.com/cmssy-io/examples/pull/102)
  `next-storefront`: on a channel with gross prices, the cart summary and the delivery methods
  showed net amounts, less than the order charged.
- **Money** [#101](https://github.com/cmssy-io/examples/pull/101)
  `next-storefront`: the product grid block showed catalogue prices to a signed-in company buyer
  and on a sales channel, not the prices they pay.
- **Money** [#99](https://github.com/cmssy-io/examples/pull/99) [#100](https://github.com/cmssy-io/examples/pull/100)
  All three storefronts printed every price in EUR, whatever currency the workspace sells in.
- **Money** [#96](https://github.com/cmssy-io/examples/pull/96)
  `next-storefront`: the order mail put a line's net unit price next to its gross total.

## 2026-10-19

- **Money** [#90](https://github.com/cmssy-io/examples/pull/90)
  `next-storefront`: a refund made in Stripe did not reach the order in cmssy, and a refund made
  in cmssy did not return the money through Stripe. After you take this change, add
  `refund.created` and `refund.updated` to the Stripe webhook, and `order.refunded` and
  `order.partially_refunded` to the cmssy webhook.
- **Money** [#89](https://github.com/cmssy-io/examples/pull/89)
  `next-storefront`: two parcel updates from Shippo that arrived together could put an older
  status over a newer one.
- **Money** [#87](https://github.com/cmssy-io/examples/pull/87)
  `next-storefront`: a label that Shippo booked but whose answer was lost stayed paid for and
  unknown to the shop. After you take this change, set `SHIPPO_WEBHOOK_TOKEN` and add the Shippo
  webhook the README describes.
- **Money** [#86](https://github.com/cmssy-io/examples/pull/86)
  `next-storefront`: a label the carrier refused could not be booked again. After you take this
  change, add `shipment.label_requested` to the cmssy webhook.
- **Money** [#85](https://github.com/cmssy-io/examples/pull/85)
  `next-storefront`: checkout accepted an address without a phone number or a state, and the
  carrier refused the label after the order was placed.
- **Money** [#83](https://github.com/cmssy-io/examples/pull/83)
  `next-storefront`: the cart did not know the delivery address before checkout. A shop whose
  delivery methods all depend on the country offered none, so nobody could place an order.
