# cmssy examples

Runnable example projects built with the [cmssy](https://www.cmssy.com) headless SDK.

Each directory is a **standalone app**. There is no workspace and no root manifest, so a fork
inherits nothing:

```bash
git clone https://github.com/cmssy-io/examples
cd examples/simple-blog
pnpm install
cp .env.example .env.local
pnpm dev
```

Each of the five shared-workspace apps ships an `.env.example` pointing at the **public cmssy demo workspace**, so a
fresh clone renders real content without a cmssy account. Point one at your own workspace with
`npx @cmssy/cli@latest link --token cs_...`. On pnpm 10+ the CLI needs `allowBuilds: { esbuild: true }`
in `pnpm-workspace.yaml` (every example ships it), or `pnpm exec cmssy` fails with
`ERR_PNPM_IGNORED_BUILDS`. `catalog-import` and `commerce-connector` are the exceptions: they write, so they
need a workspace of your own.

The [maintained Allegro connector](https://github.com/cmssy-io/connectors/tree/main/allegro-connector) includes an offline demo. This repository keeps a runnable snapshot for readers of the original guide.

## Examples

Forma, Pulse and Folio each have their own live Cmssy workspace. Run them locally with bundled samples, or connect your workspace to edit the page.

| Example | Framework | What it shows |
| --- | --- | --- |
| [Forma](./forma-store) | Next.js | Furniture store with a curated catalog, cart and optional guest pickup orders. [Live demo](https://cmssy-forma-store.vercel.app) |
| [Pulse](./pulse-saas) | Next.js | SaaS landing page with an interactive sample dashboard, pricing and FAQ. [Live demo](https://cmssy-pulse-saas.vercel.app) |
| [Folio](./folio-agency) | Next.js | Studio portfolio with project filters and case studies. [Live demo](https://cmssy-folio-agency.vercel.app) |
| [simple-blog](./simple-blog) | Next.js | Blog listing with a server `loader`, rich text, model records bound via `fields.relation` |
| [next-storefront](./next-storefront) | Next.js | The full shop: products, categories, cart, checkout, member accounts, order history, quick order and card payment as Server Actions, carrier booking (USPS, DHL Express or Deutsche Post through Shippo) from a cmssy webhook |
| [astro-storefront](./astro-storefront) | Astro | The framework integration: the same content site, catalogue and guest cart on Astro - server-rendered pages with islands only where the cart needs a browser, Astro Actions, nanostores across islands |
| [remix-storefront](./remix-storefront) | React Router 8 | The framework integration on React Router (Remix): resource routes, middleware-held request context, locale prefix routing |
| [vite-spa](./vite-spa) | React + Vite | No adapter package, no server, no proxy: the browser talks to the delivery API directly, so the block registry and `fields` work without a framework adapter |
| [catalog-import](./catalog-import) | Node script | Writing: a wholesale catalog moved from SQL Server through the admin API, kept in step with patches |
| [allegro-connector](./allegro-connector) | Node.js | Allegro Sandbox guide snapshot. [Current code and instructions](https://github.com/cmssy-io/connectors/tree/main/allegro-connector) |
| [channel-connector](./channel-connector) | Node.js | Listing API preview with an offline marketplace, command recovery, stock and sales. [English guide](./channel-connector/GUIDE.md) · [Polski](./channel-connector/GUIDE.pl.md) |
| [commerce-connector](./commerce-connector) | Node service | Stock owned by an ERP: a connector over raw GraphQL or the SDK, webhooks, an ERP simulator and an acceptance test. Not available to customers yet |

The five shared-workspace apps point at the same `cmssy-demo` workspace - one set of content, five unrelated
frontends, none of which the CMS knows about.

The four shared-workspace server-rendered apps - `simple-blog`, `next-storefront`, `astro-storefront` and
`remix-storefront` - mount the block data route at `/api/cmssy/block-data`, one helper per adapter,
same path. `vite-spa` has no server to mount it on. Without it the editor
cannot run a block's `loader`, so a block that fetches - a product grid, a blog index - stays frozen
while you configure it: changing the category changes nothing until the page is saved and the frame
reloads, and a block you have just added has no data at all. The route answers only a request
carrying an edit token the page was rendered with, minted from `draftSecret` and bound to that exact
page; a forged `x-cmssy-edit` header gets a 403, which is what CI asserts (CMS-1804, CMS-1803).

All five also declare a field or two as `localized: false` - three each, one in `simple-blog`: a
footer link's target, the category a navigation entry points at, the page a blog index lists under. None of those carry language, so
cmssy stores them once instead of once per locale and folds them back in before delivery - the
components read them unchanged.

Measured 2026-10-10 (`assertRender` counts 2026-10-19): four of the five examples register the whole block set -
`next-storefront`, `astro-storefront` and `remix-storefront` 14 `defineBlock` calls each, and
`vite-spa` 13. `simple-blog` registers 2, which is its entire surface: a `/blog` listing and
a post. Every example carries `assertRender` targets in `examples.json` and none is marked
`buildOnly`, so all five are asserted in CI - `next-storefront` 15, `astro-storefront` 22,
`remix-storefront` 24, `vite-spa` 1 and `simple-blog` 6 targets.

## Updates for a shop started from a storefront

A shop is a copy, so a later fix here does not reach it. `npx @cmssy/cli@latest template`, run in the
shop's repository, lists the changes it does not have. [CHANGELOG.md](./CHANGELOG.md) explains the
fixes in code that handles money. A pull request that fixes such code adds an entry there.

## Why this repo exists

Example code that nobody builds rots. Tutorials on cmssy.com once taught SDK APIs that had never
existed, because prose has no compiler.

On pull requests to `main`, n8n checks each changed app in a fresh checkout with
`pnpm install --frozen-lockfile`. After the app's checks, `node scripts/serve-and-assert.mjs <dir>`
builds and serves it, then verifies the `assertRender` targets from `examples.json`.
Changes to the manifest or `scripts/**` run all five web apps.

All apps run on the latest Node 22. The `-floor` jobs also check 22.13.0 for Astro and
simple-blog, and 22.22.0 for Remix and Vite. The separate catalog-import job runs
type checks and tests on 22.13.0 and the latest Node 22.

n8n runs one job at a time per PR. Different PRs can run concurrently on separate
preview ports and share the demo workspace's delivery budget.
Server-rendered apps use `CMSSY_RETRY_MODE=build`
during the render check so delivery requests can wait for `Retry-After`.
A weekly n8n job checks for SDK updates and builds the updated apps before opening a PR.

Each app installs the SDK from the registry, so what CI exercises is the published artifact rather
than a symlink into a monorepo. It is not the **packed tarball** of an unreleased SDK, which is the
remaining gap: a breaking SDK change is caught here once it is published, not before.

## Related

- `npx @cmssy/cli@latest init` - generates this same wiring into an app you already have, if you
  want an empty starting point rather than a finished one.
- [Documentation](https://www.cmssy.com/docs)
