# Forma | Design store

[Live demo](https://cmssy-forma-store.vercel.app)

![Desktop preview](preview/1440.jpg)

[Mobile preview](preview/390.jpg)

Standalone Next.js App Router starter. Run with Node 22.13+ and pnpm 11.1.2.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. No credentials needed for the sample. Run pnpm lint, pnpm typecheck and pnpm build before deploying. Deploy this folder as its own Next.js project.

## Visual editing

1. Copy .env.example to .env.local. Set the organization slug, workspace slug and server-only draft secret from your own Cmssy workspace. Never commit the secret. Set all three or leave all blank.
2. Restart and set the workspace preview URL to your running app. Use a separate workspace for each starter. Open the home page in the visual editor. Insert one Forma block, edit its fields, then publish. Empty fields use sample content.
3. Set the same environment variables on your host and redeploy. Published pages render through the Cmssy SDK. Preview and block data routes are disabled in demo mode.

Check image credits in CREDITS.md. Replace sample branding and photos with your own before launch.

## Commerce
The hosted demo and editor preview simulate checkout in memory, even with a populated catalog. Nothing is sent. For live pickup sales, add simple EUR products in Cmssy with public delivery access and gross prices in euros (165 for €165), enable guest checkout without required shipping or custom fields and fill the Forma collection with unique product record IDs, photos and matching tax-inclusive EUR prices. Set a pickup location and CMSSY_ENABLE_ORDERS=true on the server only after validating a test workspace. The server builds a fresh cart, verifies currency, quantities and gross total, then submits the expected total. Payment is collected in person. No card processor, shipping, account or persistent cart. Confirm uncertain order status in the admin before resubmitting.
