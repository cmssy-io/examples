import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/source-serif-4";
import "./site.css";
import { headers } from "next/headers";
import { CMSSY_LOCALE_HEADER } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";
import { SectionLinks } from "@/blocks/SectionLinks";
export default async function Layout({ children }: { children: ReactNode }) {
  const lang = cmssy ? (await headers()).get(CMSSY_LOCALE_HEADER) : null;
  return (
    <html lang={lang || "en"}>
      <body>
        <SectionLinks />
        <a href="#content" className="skip">
          Skip to content
        </a>
        <main id="content">{children}</main>
        {process.env.VERCEL_GIT_REPO_OWNER === "cmssy-io" &&
          process.env.VERCEL_GIT_REPO_SLUG === "examples" && (
            <aside className="source">
              Open-source Folio starter{" "}
              <a href="https://github.com/cmssy-io/examples/tree/main/folio-agency">
                View code ↗
              </a>
              <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fcmssy-io%2Fexamples%2Ftree%2Fmain%2Ffolio-agency">
                Deploy on Vercel ↗
              </a>
            </aside>
          )}
      </body>
    </html>
  );
}
