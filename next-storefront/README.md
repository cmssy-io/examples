# next-storefront

A full-featured [Next.js](https://nextjs.org) (App Router) showcase of the headless
[cmssy](https://www.cmssy.com) CMS: an editable, SEO-ready content site **plus a working
storefront** with member sign-in, products, cart and checkout.

> Looking for a blank slate to build on? Use
> **[simple-blog](../simple-blog)** - the minimal
> clone-and-grow template. This repo is the _demo_: it shows what the SDK can do.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Fnext-storefront&env=CMSSY_ORG_SLUG,CMSSY_WORKSPACE_SLUG,CMSSY_DRAFT_SECRET,CMSSY_SESSION_SECRET&envDescription=Your%20cmssy%20org%20slug,%20workspace%20slug%20and%20draft%20secret%20from%20Settings%20-%20Headless,%20plus%20a%20session%20secret%20for%20the%20shop&envLink=https%3A%2F%2Fwww.cmssy.com%2Fdocs%2Fstart%2Finstallation&project-name=cmssy-next-storefront&repository-name=cmssy-next-storefront)

> **Try it instantly.** `.env.example` already points at the public demo workspace, so
> `cp .env.example .env.local && pnpm dev` renders real content with no cmssy account.
> `CMSSY_DRAFT_SECRET` is required by the config but is only verified for _draft preview_
> (which needs your own workspace), so the placeholder it ships is enough - it is 16+
> characters, which `/api/draft` requires of any secret before it will run. For your own
> site, use the real secret generated under **Settings → Headless**.

> **Deploying?** `CMSSY_SESSION_SECRET` seals the customer session cookie; the cart cookie is a random token minted on the first cart write. The value in
> `.env.example` is a placeholder - generate your own before putting this anywhere real:
> `openssl rand -base64 32`.

## Using the built-in product starter

Link your own workspace and set `NEXT_PUBLIC_CMSSY_STARTER_MODEL=products` before
starting or building the app. Use the actual starter slug (`products-2` through
`products-10` if the original slug was taken). Restart dev or rebuild after a
change. Leave it unset for the demo's `product`, `category` and `brand` models.

Publish a product with a name, unique SKU, price and stock, then visit `/c/all`.
The storefront reads the workspace catalogue and available stock. It uses
`/catalog/<record-id>` for stable links and skips the demo category and brand
dictionaries. Keep the shipped model types in this mode. Running `pnpm types`
replaces the demo schema that the example also compiles against.

For a phone accessory shop, add a public `phones` model with a required,
sortable `name` field. Add a readable `compatible` relation (hasMany to
`phones`) to the starter product model. Publish the phone records and link
each accessory to all supported models. Set
`NEXT_PUBLIC_CMSSY_COMPATIBILITY_MODEL=phones` before building.

The shopper can search for one model. The catalogue applies
`?compatible=<phone record ID>` before paging, together with search, stock
and price. A stale selection shows no results until cleared. The picker
reads up to 5,000 phone names in pages of 50, independently of product count.
Give each phone a unique display name in each locale, including the year or
model code when needed. Ambiguous names are omitted. Above 5,000 phones or
if the dictionary cannot be read, the picker is unavailable. The catalogue
still works and an active phone filter can be cleared.
Public dictionaries are cached per locale for one minute. Preview bypasses
this cache. Leave the setting unset for the standard starter.

### Large starter catalogues

For large imports, set `CMSSY_PRODUCT_SITEMAP=build` at build time and
runtime. Run `pnpm build` with the same workspace settings as the server.
The preparation script uses anonymous delivery access and the SDK build
retry policy. It reads public records in batches of 50 and saves only IDs of
products with a readable, nonblank SKU, as required by the product page. Allow for
401 reads for 20,001 products, plus any retries. Pages are spaced at least
250 ms apart, so this takes at least 100 seconds. Each page has a four-minute
deadline including SDK retries. Build off-peak and pause imports while
building. Count changes, duplicate IDs and missing continuations fail
the build, but equal-count substitutions can go undetected.

Deploy `build/product-sitemap.json` with the server. Next traces it for
the relevant routes. Refresh it with a new build when publishing or
unpublishing products, changing languages or switching workspaces. Until then the URL list
can be stale. Product pages still read live data. For `pnpm dev`, run
`NODE_ENV=development node prepare-sitemap.mjs` first or leave the option unset.

On a custom origin, submit the maps listed in `/robots.txt`.
`/sitemap.xml` keeps pages and the catalogue index. Product URLs move
to `/sitemap-products-0.xml`, `/sitemap-products-1.xml` and so on.
A demo origin still disallows crawling. Without the option, products
remain in the live sitemap.

Configure checkout, shipping and payment separately in your workspace. For a
local check use a test workspace with pickup and manual payment. With one unit
left, only one of two competing checkouts should succeed. After a return with
restocking, verify that one unit becomes available again.

## What's inside

### Content site

- **One catch-all route** renders every cmssy page - you only set the org, workspace slug
  and draft secret.
- **Live visual editing** - the cmssy editor frames your running site and edits in place,
  header and footer included (they are layout blocks).
- **Fourteen blocks** backing the [block recipes](https://www.cmssy.com/docs/blocks), each
  with its field schema next to the component and a co-located CSS Module:
  - `hero`, `prose` (sanitized server-side with `sanitize-html`), `faq`, `value-props`,
    `stats-band`, `feature-media`, `cta-banner`, `promo-strip`
  - `blog-index` - loads published child pages with `client.pages.list({ parent, locale })`
  - `category-grid`, `product-grid`, `shop-hero` - catalogue blocks reading model records
  - `site-header`, `site-footer` - layout blocks, editable in place

### Storefront

The storefront uses `client.commerce.prices.public` for the anonymous channel
probe and `client.pages.list` for blog cards. Custom queries handle the rest
of the shopping flow.

- **Typed queries** - `graphql/**/*.graphql` → `pnpm codegen` → `services/*.ts`. A field
  the API does not have is a build error, not a runtime `undefined`.
- **Member auth** - app-owned: `lib/cmssy/session-crypto.ts` seals a `jose`-signed session
  into an httpOnly cookie, `proxy.ts` refreshes it, and the access token never reaches
  client JS.
- **Products** - `lib/catalog.ts` reads the `product` and `category` models (server-rendered,
  filtered by category, brand and stock state). A product lives at
  `/catalog/<category slugs, root first>/<product slug>`; a category may name another one as its
  `parent`, and `/c/<slug>` of a category with others below it lists the whole branch, while the
  header, the mega menu and the category lists show only the categories with nothing below them.
- **Cart + checkout** - Server Actions in `lib/actions/`, optimistic UI with `useOptimistic`,
  cart bound to a random cart token, minted on the first write and merged into the member's cart on sign-in.
- **Order history** - `/account` and `/order/[id]`, read through `services/orders.ts`.
- **Sales channels and buyer prices** - `/channel/<key>` enters one of the channels listed in
  `lib/channel.ts` (a cookie, a banner, a cart per channel); `services/prices.ts` lays the
  buyer's or channel's prices over individual products. Listings use
  `client.commerce.products.catalog()` to apply visibility, search, facets and effective
  prices before returning one page of 20 cards. The menu fetches up to eight products when
  opened. Only the sitemap walks all products by cursor. For offsets above 10,000, narrow
  the search. Branches with more than 250 categories offer subcategory links. Above 250
  brands, title and SKU search remain available without brand facets. Direct brand links
  still filter products. If both dictionaries exceed 250 entries, selecting several brands
  in a branch prompts for a subcategory and preserves the selected filters.
  Every price is formatted in the currency the API returns with it; on a channel that sells in
  another currency than the workspace default, a product with no price in that currency is not
  listed and its page is a 404.
- **Company accounts** - `/account` shows the member's company, role and price list, and a
  company-orders tab when the role grants `orders.company.read`; reverse charge prints its
  legal note and the buyer's VAT id on the cart and every order page.
- **Member account** - `/account` edits the profile, the login and the password, and deletes the
  account; `/verify-email`, `/reset-password`, `/forgot-password` and `/confirm-login-change`
  host the links this app emails (see [Member account emails](integrations.md#member-account-emails)).

The storefront routes (`/c`, `/catalog`, `/p`, `/cart`, `/account`, `/order`, `/quick-order` and
the account pages above) are plain
app routes, not CMS pages, so they don't consume the workspace's page quota. The catalogue
lives in the `product` data model.

## Quickstart

```bash
git clone https://github.com/cmssy-io/examples
cd examples/next-storefront
pnpm install
cp .env.example .env        # then fill in the values below
pnpm dev                    # http://localhost:3000
```

Two generators, both committed so a fresh clone builds without running either:

| Command        | Reads                        | Writes               |
| -------------- | ---------------------------- | -------------------- |
| `pnpm codegen` | the live delivery **schema** | `graphql/generated/` |
| `pnpm types`   | the workspace's **models**   | `graphql/models.ts`  |

Re-run `codegen` after editing a `.graphql` file, and `types` after changing a model in
the CMS - then `pnpm typecheck`. A field you removed in the CMS becomes a compile error
here, which is the point.

### Environment

Four values (cmssy cloud handles the rest):

| Variable               | Where to find it                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `CMSSY_ORG_SLUG`       | cmssy dashboard -> Settings -> Headless                                                  |
| `CMSSY_WORKSPACE_SLUG` | cmssy dashboard -> Settings -> Headless                                                  |
| `CMSSY_DRAFT_SECRET`   | cmssy dashboard -> Settings -> Headless (generated per workspace - copy the exact value) |
| `CMSSY_SESSION_SECRET` | Generate one: `openssl rand -base64 32`. Seals the member session cookie.                |

### Optional integrations

Checkout supports invoice orders with the settings above. To add other services, follow the
[storefront integration guide](integrations.md).

- [Stripe payments and refunds](integrations.md#stripe-configuration)
- [Shippo labels](integrations.md#shipping-a-paid-order-with-shippo) and [tracking](integrations.md#following-the-parcel)
- [Member account emails](integrations.md#member-account-emails) and [order emails](integrations.md#order-emails-with-resend)

## Project structure

```
app/(shop)/
  page.tsx               the home page (createCmssyPage pinned to "/")
  [...path]/page.tsx     catch-all: every other cmssy page
  cmssy-edit/            dedicated dynamic route for verified editor requests
  layout.tsx             header/footer layout blocks + cart/user providers
  c/[slug]/              category pages (model records, not CMS pages)
  catalog/[...path]/     the product page: /catalog/<category slugs>/<product slug>
  p/[slug]/              permanent redirect to the product's /catalog/... address
  cart/ account/ order/  cart, sign-in, order history and receipts
app/api/draft/route.ts   draft/preview mode entry (createDraftRoute)
app/api/stripe/webhook/  verifies Stripe's signature, records the payment on the order
app/api/cmssy/webhook/   verifies cmssy's signature, books a paid order's parcel, mails account links
app/api/shippo/webhook/  checks the URL token, writes carrier tracking and recovered labels on the parcel
app/sitemap.ts robots.ts SEO built from the workspace's pages plus the catalogue
blocks/                  14 blocks; each is block.ts + Component.tsx + CSS Module
cmssy/
  blocks.ts              the block registry (single source of truth)
  editor.tsx             lazy-loads blocks for the visual editor
  editable-layout.tsx    mounts header/footer through the edit bridge
graphql/                 one .graphql file per operation + codegen output (committed)
services/                pages, site, layout, seo, cart, auth, orders, payments
lib/cmssy/               session sealing, cart + member tokens, request helpers
lib/actions/             Server Actions for cart, checkout + payment and auth
lib/stripe.ts            the Stripe client, present only when STRIPE_SECRET_KEY is set
cmssy.config.ts          org + workspaceSlug + draftSecret + resolveLocale
codegen.ts               types the .graphql files against the live delivery schema
proxy.ts                 locale header, session refresh, verified edit rewrite, CSP
styles/                  plain CSS - cmssy does not control styling (no Tailwind)
```

## How it works

- **Rendering** - `app/(shop)/[...path]/page.tsx` calls `createCmssyPage(cmssy, blocks, { editor })`.
  It fetches the published page for the current path and renders its blocks; `app/(shop)/page.tsx`
  does the same pinned to `/`. SEO is the app's own - `services/seo.ts` in `generateMetadata`.
- **Data** - `services/gateway.ts` creates the delivery client. Use its resources for
  common reads and `client.graphql.query` for generated operations such as shop settings.
- **Editing** - the cmssy editor opens your site in an iframe. `proxy.ts` verifies the edit
  request, rewrites it onto `/cmssy-edit` and applies the CSP `frame-ancestors` so only the
  cmssy admin can frame and live-patch blocks. Run `pnpm smoke:edit` with
  `SMOKE_BASE_URL` set to the running storefront. It checks the layout and picks
  a second language from `client.site.locales()` when the workspace has one.
- **Drafts** - the editor hits `/api/draft?secret=<CMSSY_DRAFT_SECRET>` to enter preview mode
  and see unpublished content. In draft mode the product page, listings, search and facets also
  read unpublished products and brands (`lib/cmssy/preview-secret.ts`), past the shared brand
  cache, so a draft never reaches a visitor. The secret stays on the server.
- **Product addresses** - the product page is `app/(shop)/catalog/[...path]/page.tsx`. Its
  address is `/catalog/<root category slug>/.../<the product's category slug>/<product slug>`,
  unprefixed in the default language and under `/<locale>` in the others; a product without a
  category is `/catalog/<product slug>`. `lib/category-tree.ts` builds it by following
  `category.parent` (a relation of the `category` model to itself), at most 10 categories deep;
  a chain that loops, names a missing parent or runs deeper falls back to the product's own
  category. Set the `product` model's `urlPattern` in cmssy to
  `/{locale?}/catalog/{category.parent*.slug}/{slug}` and the record editor frames a product at
  exactly that address. cmssy gives no address at all for a product without a category or with
  such a broken chain, so those two fallbacks serve the shop's own links only: the record has no
  **View on site** link and no frame until its category is set. The last segment alone finds the product, so any other `/catalog/...`
  path that ends in its slug, and the short `/p/<slug>`, answer with a permanent redirect to the
  canonical address, the query string kept; an unknown slug is a 404.
- **Unsaved text in the record editor** - while an editor types in a product's record, the
  framed product page shows the text before it is saved: `lib/catalog-product.ts` lays it over
  the fetched product with `withCmssyRecordDraft`, only in draft mode and only for a payload
  signed with the draft secret, and the page hands its `applied` to `CmssyRecordDraftPreview`,
  which tells the editor what was applied. With a piece of the wiring missing the page shows a
  change after the save and says which piece in development - the server console, or the framed
  page's browser console when `proxy.ts` did not handle the request. The address stays the saved record's, so an unsaved slug or category
  never redirects the frame. Nothing overlaid is cached. That loader is a file of its own because
  `@cmssy/next/server` cannot be imported where a client bundle can reach it.
- **Server loaders** - a block's `loader` runs only on the server (never in the browser or the
  editor), so dependencies like `sanitize-html` and the delivery client stay out of the client
  bundle. See `blocks/prose` and `blocks/product-grid`.
- **Sessions** - the member session is sealed with `jose` into an httpOnly cookie and refreshed
  in `proxy.ts`; the cart rides a separate random token, minted on the first cart write, and merges into the member cart on
  sign-in. All of it is app-owned - the SDK ships no auth or commerce helpers.

## Responsive images

[Next.js config](next.config.mjs) points to the [cmssy image loader](lib/image-loader.ts)
from `@cmssy/next` 20.10.0 or later. Set `sizes` to match the layout. The browser
picks a width from `srcset` and requests it directly from the cmssy CDN.
Use `unoptimized={!canResizeImage(src)}` to serve local files, GIFs, SVGs,
signed URLs and existing crops as supplied. See [Next.js images](https://www.cmssy.com/docs/content/media#nextjs-images).

## Add your own block

1. Create `blocks/<name>/block.ts` with `defineBlock({ type, props, component, loader? })`.
2. Add the component next to it.
3. Register it in `cmssy/blocks.ts`.

It then appears in the editor's block picker automatically. Full guide:
[Building blocks](https://www.cmssy.com/docs/blocks/define).

## Deploy

Use the **Deploy with Vercel** button above, or push to any Node 22.13+ host. Set the
environment variables in your host's dashboard. After deploying, open the site in the cmssy
editor to start editing visually.

## Updates from the template

A shop you start from this folder is a copy, so a later fix here does not reach it. Run this in
your shop's git repository to see which template changes it does not have and which files you can
take as they are:

```bash
npx @cmssy/cli@latest template
```

It changes nothing in your project. A fix in code that handles prices, payments, refunds or delivery
is marked **Money** in the report, with what went wrong. The full list is in
[CHANGELOG.md](https://github.com/cmssy-io/examples/blob/main/CHANGELOG.md). The
[CLI guide](https://www.cmssy.com/docs/api/cli#cmssy-template) explains the report, how to take a
change and how to run the check in CI.

## Learn more

- [cmssy docs](https://www.cmssy.com/docs)
- [Installation](https://www.cmssy.com/docs/start/installation) · [Quickstart](https://www.cmssy.com/docs/start/quickstart)
- [Block recipes](https://www.cmssy.com/docs/blocks) · [Branding](https://www.cmssy.com/docs/editor/branding)
