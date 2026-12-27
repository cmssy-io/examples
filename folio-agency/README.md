# Folio | Independent studio portfolio

A studio portfolio with filterable projects, art-directed covers and case studies. Navigate within a discipline or explore all projects.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Ffolio-agency)

[Live demo](https://cmssy-folio-agency.vercel.app)

![Desktop preview](preview/1440.jpg)

[Mobile preview](preview/390.jpg)

Standalone Next.js App Router starter. Run with Node 22.13+ and pnpm 11.1.2.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:3000. No credentials needed for the sample. The Deploy button also works without environment variables. Run pnpm lint, pnpm typecheck and pnpm build before deploying. Deploy this folder as its own Next.js project.

## Visual editing

Studio introduction → Case studies → About → Contact

Navigation hides links to missing sections and targets the first instance of a repeated section.

1. Copy .env.example to .env.local. Set the organization slug, workspace slug and server-only draft secret from your own Cmssy workspace. Never commit the secret. Set all three or leave all blank.
2. Restart and set the workspace preview URL to your running app. Use a separate workspace for each starter. Open the home page in the visual editor. Review any block manifest proposal in Settings → Headless. Add the blocks above in order, or choose Folio (complete page) for a single block. Edit the fields and publish. A blank project title hides that project. Clearing the list hides the gallery. Each gallery displays up to 16 named projects in editor order. The dialog uses the per-use alt (including decorative), then the cover description, then the asset alt or project title. Keep cover typography short. Set the SEO title and description in page settings.
3. Set the same environment variables on your host and redeploy. Published pages render through the Cmssy SDK. Preview and block data routes are disabled in demo mode.

Set a short studio name, single contact address (hello@example.com is only used in the standalone demo, missing or invalid addresses hide the contact link), biography and project list. Filters follow the project disciplines. Check image credits in CREDITS.md. Replace sample branding and photos with your own before launch.
