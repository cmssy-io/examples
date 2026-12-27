# astro-storefront

An [Astro 7](https://astro.build) showcase of the headless [cmssy](https://www.cmssy.com) CMS:
an editable, SEO-ready content site **plus the storefront surface a headless shop needs from
its framework** - catalogue, product pages, a guest cart and checkout - on the same workspace
as [next-storefront](../next-storefront) and [remix-storefront](../remix-storefront), written
the Astro way: every page is server HTML, and only the parts that need a browser - the header's
cart button, the buy box, the cart drawer - hydrate as islands.

The full shop lives in [next-storefront](../next-storefront): member accounts and the sealed
session, order history, quick order, card payment. This example stops where the
framework-specific work stops, so what is left is what an Astro developer has to write to put
cmssy content and commerce on Astro - see [What this example leaves out](#what-this-example-leaves-out).

```bash
cp .env.example .env.local
pnpm install && pnpm dev
```

Needs Node 22.13 or newer - the astro 7 compiler asks for 22.12, and the pinned pnpm refuses to run below 22.13.

> **Try it instantly.** `.env.example` already points at the public demo workspace, so
> `cp .env.example .env.local && pnpm dev` renders real content with no cmssy account.
> `CMSSY_DRAFT_SECRET` is only verified for _draft preview and editing_, which need your own
> workspace, so the placeholder it ships is enough.

This app talks to cmssy through `@cmssy/astro`, which depends on `@cmssy/core` and nothing
else - no React in the data path, no Next anywhere. A test in the SDK fails the build if that
ever stops being true.

## What's inside

### Content site

- `src/middleware.ts` - two middlewares in sequence. The shop's (`src/shop/middleware.ts`)
  reads the cart cookie into `Astro.locals.shop`. Then `cmssyMiddleware` from `@cmssy/astro`
  resolves the language and strips its prefix (`/no/c/bearings` renders
  `src/pages/c/[slug].astro` with the locale set), routes a verified editor request to
  `/cmssy-edit`, and applies the CSP that lets the admin frame the site.
- `src/cmssy/site.ts` defines the block registry and delivery configuration with
  `createSite<Models>()`. The public and editor routes both call `site.resolve(Astro)`.
- `src/pages/[...path].astro` renders `route.Content` on the server and hydrates
  only the header and cart drawer. Missing pages keep their navigation and HTTP 404.
- `src/pages/cmssy-edit/[...path].astro` passes the verified editor data to a React
  island for the page, header and footer. The block data endpoint uses `site.blockData`.
- **Fourteen blocks** in `src/cmssy/`, each with its field schema next to the component and
  a co-located CSS Module: `hero`, `prose` (sanitized server-side), `faq`, `value-props`,
  `stats-band`, `feature-media`, `cta-banner`, `promo-strip`, `blog-index`,
  `category-grid`, `product-grid`, `shop-hero`, and the two layout blocks `site-header`
  and `site-footer`, editable in place.
- `src/pages/sitemap.xml.ts`, `src/pages/robots.txt.ts` - SEO is the app's own code. The
  sitemap lists every published page and the catalogue (`/c/*`, `/p/*`), once per enabled
  language with `hreflang` alternates, and drops drafts and the workspace's 404 page.

### Storefront

The storefront uses `client.commerce.products.catalog` for product cards,
`client.records.list` for brands and categories, and `client.graphql.query` for blog posts with custom translation fallback.
The app keeps its own queries for variant detail, checkout and receipts.

- **Typed queries** - `src/graphql/**/*.graphql` → `pnpm codegen` → `src/services/*.ts`.
  A field the API does not have is a build error, not a runtime `undefined`.
- **Products** - `src/services/catalog.ts` resolves the product, category and brand models.
  Search, category branches, filters, sorting and pagination come from the URL.
  The server returns 20 cards per page plus totals and facets across all matches.
  Opening a menu category fetches up to eight links from `/api/menu`.
  At offset 10,000, the next step is to narrow the search. Branches with more
  than 250 category IDs show a subcategory picker. With over 250 brands, SKU
  and title search still work and direct links keep selected brands. When both
  brand and category lists exceed 250, selecting multiple brands on a branch
  prompts for a subcategory.
  The sitemap follows `client.commerce.products.list` cursors to the end.
- **Cart + checkout** - [Astro Actions](https://docs.astro.build/en/guides/actions/) in
  `src/actions/index.ts`: `actions.cart.*`, inputs typed with `astro/zod`, failures thrown
  as `ActionError`. The islands call them through `src/lib/actions/`, which turns the
  `{ data, error }` result back into a thrown error so the UI code reads the same as in the
  Next and Remix shops. Optimistic UI with `useOptimistic`; the cart is bound to an httpOnly
  cart cookie the shop middleware reads and `src/shop/context.ts` mints on the first write.
  A shipping method can be limited to countries, and the cart quotes methods only for the address
  it holds. So the checkout form sends the address to the cart (`cart.setShippingAddress`) as soon
  as it is complete, and again when it changes. The country list comes from the enabled methods.
  Checkout sends the total on the screen (`expectedTotal`). If cmssy computes another one, no order
  is placed: the cart shows the new total and asks the buyer to place the order again.
- **Order receipt** - checkout answers with the order and its one-time access token, and
  `/order/[id]?token=…` renders the receipt from `public.order.byToken`. That link is the
  guest's only way back to the order, and the page says so.

The storefront routes (`/c`, `/p`, `/cart`, `/order`) are plain Astro pages, not CMS pages,
so they don't consume the workspace's page quota. The catalogue lives in the `product` data
model.

### What this example leaves out

Everything beyond the guest cart and checkout - the screens [next-storefront](../next-storefront)
shows once - is deliberately not here:

- **Member sign-in and registration** - the sealed `jose` session cookie, its refresh in
  middleware, and the `siteMember.*` mutations behind it.
- **Order history** - `/account`, and `account.orders` / `account.order` read with the
  member's token. Here `/order/[id]` is reachable by access token only.
- **Quick order** by SKU.
- **Card payment** - Stripe Checkout and the webhook that records the payment on the order.
  Checkout here places the order on the invoice (net-30) flow. Deploying this over a version
  that had Stripe configured? Delete that deployment's Stripe webhook endpoint and drop
  `STRIPE_*` and `CMSSY_SESSION_SECRET` from the project: a Checkout session opened before the
  switch has nowhere left to report its payment. `CMSSY_API_TOKEN` can stay - the cart uses it
  now (see Environment).

`/account` and `/quick-order` answer a 404 card that says where those screens live - the
demo content still links to them - and CI asserts the 404, as it does for the deleted API
routes and actions: a 200 there would mean the cut grew back. None of it needs anything from Astro that the cart does
not already show - a cookie written in middleware, an action, an island - which is why one
copy of it, in Next, is enough.

### Islands, and what stays on the server

React context does not cross an island boundary - each `client:load` component is its own
React root. So the state that several islands share lives in two
[nanostores](https://github.com/nanostores/nanostores) atoms instead of a provider:
`src/components/shop/cart-store.ts` (the cart, plus `useCart()` with its optimistic
updates) and `cart-ui.ts` (drawer open, "added" toast). The header's cart count, the buy
box and the drawer read the same atom.

What each island needs from the request - locale and the cart the server already fetched -
is computed once in `src/shop/page-state.ts` and passed as a `shop` prop.
`src/components/shop/island.tsx` wraps it in the locale provider and seeds the cart atom, and
`shopIsland(Component)` is how every entry in `src/islands/` gets that wrapper. A component
that calls a shop hook only ever renders under one of those roots; the server-rendered
parts (`Blocks.tsx`, the footer `Region`) get a `LocaleProvider` and nothing more.

| Hydrates (`src/islands/`)                                          | Server HTML                         |
| ------------------------------------------------------------------ | ----------------------------------- |
| header region - the two layout blocks, for cart button + mega menu | every page block, the footer region |
| cart drawer, cart view, buy box, catalog grid and controls         |                                     |
|                                                                    | product gallery, specs, prose       |
|                                                                    | the order receipt                   |

One deliberate difference from the Next and Remix shops: the homepage product grid links
through to the product page instead of quick-adding. Quick add is a hook-using button, and
hydrating a page block to get it would make every page that uses the grid ship React. It
lives on the catalogue and product pages, where the grid is already an island.

## Responsive images

[responsiveImage](src/lib/responsive-image.ts) builds `src`, `srcSet` and `sizes` for
a native React image. The browser requests one width directly from the cmssy CDN.
Set `sizes` to the rendered width in your layout, for example
`<img {...responsiveImage(src, "64px")} alt={alt} />` for a gallery thumbnail.
The helper preserves existing crops, signed URLs, GIFs, SVGs and external images.
See [Astro and Remix images](https://www.cmssy.com/docs/content/media#astro-remix-images).

## Generators

Two generators, both committed so a fresh clone builds without running either:

| Command        | Reads                        | Writes                   |
| -------------- | ---------------------------- | ------------------------ |
| `pnpm codegen` | the live delivery **schema** | `src/graphql/generated/` |
| `pnpm types`   | the workspace's **models**   | `src/graphql/models.ts`  |

Re-run `codegen` after editing a `.graphql` file, and `types` after changing a model in the
CMS - then `pnpm typecheck`, which runs `astro check` and covers the `.astro` files too
(`astro build` does not typecheck them). CI fails if either output is stale, and if
`@cmssy/cli` drifts from the `@cmssy/core` version the app runs.

### Environment

| Variable               | Where to find it                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `CMSSY_ORG_SLUG`       | cmssy dashboard -> Settings -> Headless                                                                                 |
| `CMSSY_WORKSPACE_SLUG` | cmssy dashboard -> Settings -> Headless                                                                                 |
| `CMSSY_DRAFT_SECRET`   | cmssy dashboard -> Settings -> Headless (generated per workspace)                                                       |
| `CMSSY_SITE_URL`       | The public origin, used in `sitemap.xml` and `robots.txt`. On Vercel, `VERCEL_PROJECT_PRODUCTION_URL` stands in for it. |
| `CMSSY_RETRY_MODE`     | Optional: `build` or `interactive`, applied to every delivery request. CI sets `build` (see the root README); unset, the framework default applies. |
| `CMSSY_API_TOKEN`      | Optional, server-only: a `cs_...` API token of this workspace (cmssy dashboard -> Settings -> API tokens). Set, the cart calls forward each shopper's address with it, so cmssy's per-address cart limits count shoppers rather than this server; unset, every shopper shares this server's budget. The address is the first `x-forwarded-for` hop, else `x-real-ip`, so deploy behind a proxy that overwrites both with the connecting address (Vercel does); behind one that passes a client's value through, a shopper can pick the address cmssy counts them under. |

## Project structure

```
src/middleware.ts        shop cookie middleware, then the cmssy adapter middleware
src/actions/index.ts     Astro Actions: cart.*, the only writes the browser can make
src/pages/
  [...path].astro        every cmssy page (index + catch-all), plus the shop 404
  cmssy-edit/            the editor route, bridge as a React island
  c/[slug].astro p/[slug].astro cart.astro order/[id].astro
  api/cmssy/block-data.ts   server loaders for the visual editor
  sitemap.xml.ts robots.txt.ts   SEO built from the workspace's pages plus the catalogue
src/layouts/shop-layout.astro   header island + footer region around the storefront pages
src/islands/             the client:load entry points, one per interactive surface
src/shop/                the cart cookie, the per-request context, the middleware, page state
src/cmssy/               14 blocks (component + schema + CSS Module), the registry, the editor
src/components/shop/     cart, buy box, catalogue and order-receipt UI; the nanostores
src/graphql/             one .graphql file per operation + codegen output (committed)
src/services/            pages, site, seo, posts, catalog, cart, orders
src/lib/cmssy/           the cart token, the cart transport, the retry budget
src/lib/actions/         the browser side of the cart actions
src/cmssy.config.ts      org + workspaceSlug + draftSecret + siteUrl
codegen.ts               types the .graphql files against the live delivery schema
src/styles/              plain CSS - cmssy does not control styling (no Tailwind)
```

## Prove the editor works

```bash
pnpm dev &
SMOKE_BASE_URL=http://localhost:4321 pnpm smoke:edit
```

A build cannot tell you whether the editor lives. This can. It needs a server
already running and the base URL to point at - as an argument or in
`SMOKE_BASE_URL`. `CMSSY_DRAFT_SECRET` comes from `.env.local`, which the script
loads itself. The check expects the workspace to have an editable layout with blocks.

## Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Fastro-storefront&env=CMSSY_ORG_SLUG,CMSSY_WORKSPACE_SLUG,CMSSY_DRAFT_SECRET,CMSSY_SITE_URL&envDescription=Your%20cmssy%20org%20slug%2C%20workspace%20slug%20and%20draft%20secret%20from%20Settings%20-%20Headless%2C%20and%20the%20public%20origin%20this%20site%20will%20be%20served%20from.&envLink=https%3A%2F%2Fwww.cmssy.com%2Fdocs%2Fstart%2Finstallation&project-name=cmssy-astro-storefront&repository-name=cmssy-astro-storefront)

Set **Root Directory** to `astro-storefront` - each example in this repo is a standalone app.

`astro.config.mjs` uses the Vercel adapter unless `LOCAL_SERVE` is set, so `pnpm build`
produces exactly what Vercel deploys. That adapter has no `preview` command, which is
why serving the build yourself is `pnpm build:local && pnpm start` - it swaps in the
Node adapter for that one build.

`sanitize-html` is bundled into the server function (`vite.ssr.noExternal`) rather than
loaded from `node_modules`: it is CommonJS and `require()`s `htmlparser2`, which is ESM-only,
and Vercel's Node 22 function runtime refuses that where a plain `node` does not.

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
