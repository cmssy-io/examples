# Pulse | Subscription analytics landing page

A SaaS marketing page with interactive subscription metrics, CSV export, monthly and yearly plans, and FAQ. The chart uses sample data.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Fpulse-saas)

[Live demo](https://cmssy-pulse-saas.vercel.app)

![Desktop preview](preview/1440.jpg)

[Mobile preview](preview/390.jpg)

Standalone Next.js App Router starter. Run with Node 22.13+ and pnpm 11.1.2.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. No credentials needed for the sample. The Deploy button also works without environment variables. Run pnpm lint, pnpm typecheck and pnpm build before deploying. Deploy this folder as its own Next.js project.

## Visual editing

Introduction → Interactive dashboard → Product features → Subscription pricing → Questions

Use one instance of each section per page. The navigation uses their section IDs.

1. Copy .env.example to .env.local. Set the organization slug, workspace slug and server-only draft secret from your own Cmssy workspace. Never commit the secret. Set all three or leave all blank.
2. Restart and set the workspace preview URL to your running app. Use a separate workspace for each starter. Open the home page in the visual editor. Add the blocks below in order, or choose Pulse (complete page) for a single block. Edit the fields and publish. Unset text may use sample copy. Clearing an editable list removes its entries. Navigation hides links to missing sections and targets the first instance when duplicated. Configure page SEO in Cmssy. The canonical URL uses the production deployment host and the page path.
3. Set the same environment variables on your host and redeploy. Published pages render through the Cmssy SDK. Preview and block data routes are disabled in demo mode.

Set the HTTPS signup URL, pricing, headline and FAQ in Pulse. The chart uses local sample data. Without a signup URL the call to action opens the interactive dashboard. Replace sample branding with your own before launch.
