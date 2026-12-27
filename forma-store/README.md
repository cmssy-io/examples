# Forma | Design store

A furniture shop with category filters, price sorting, shareable product links and a bag that survives a reload. The sample checkout is simulated.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Fforma-store)

[Live demo](https://cmssy-forma-store.vercel.app)

![Desktop preview](preview/1440.jpg)

[Mobile preview](preview/390.jpg)

Standalone Next.js App Router starter. Run with Node 22.13+ and pnpm 11.1.2.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. No credentials needed for the sample. The Deploy button also works without environment variables. Run pnpm lint, pnpm typecheck and pnpm build before deploying. Deploy this folder as its own Next.js project.

## Visual editing

Room gallery → Collection and bag → Studio story

Use one instance of each section per page. The navigation uses their section IDs.

1. Copy .env.example to .env.local. Set the organization slug, workspace slug and server-only draft secret from your own Cmssy workspace. Never commit the secret. Set all three or leave all blank.
2. Restart and set the workspace preview URL to your running app. Use a separate workspace for each starter. Open the home page in the visual editor. Add the blocks below in order, or choose Forma (complete page) for a single block. Edit the fields and publish. Unset text may use sample copy. Clearing an editable list removes its entries. Navigation hides links to missing sections and targets the first instance when duplicated. Configure page SEO in Cmssy. The canonical URL uses the production deployment host and the page path.
3. Set the same environment variables on your host and redeploy. Published pages render through the Cmssy SDK. Preview and block data routes are disabled in demo mode.

The gallery accepts three images. For room, studio and product images, Cmssy per-use alt text takes priority. Mark an image as decorative to keep its alt empty. Otherwise the studio description overrides the library description. Incomplete products, duplicate IDs and invalid prices are excluded. Check image credits in CREDITS.md. Replace sample branding and photos with your own before launch.

## Commerce
The hosted demo and editor preview simulate checkout in memory, even with a populated catalog. Nothing is sent. For live pickup sales, add simple EUR products in Cmssy with public delivery access and gross prices in euros (165 for €165), enable guest checkout without required shipping or custom fields and fill the Forma collection with unique product record IDs, photos and matching tax-inclusive EUR prices. Set a pickup location and CMSSY_ENABLE_ORDERS=true on the server only after validating a test workspace. The server builds a fresh cart, verifies currency, quantities and gross total, then submits the expected total. Payment is collected in person. No card processor, shipping or account is required. The bag stays on this device per workspace, page and block. Live checkout requires browser storage and Web Locks. After an interrupted checkout, retry the same bag and email on the same device. The saved guest session and idempotency key retrieve the original result. Confirm the order status in the admin before clearing storage or starting a new purchase.
