import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/source-serif-4";
import "./site.css";
import { metadata as copy } from "@/blocks/site";
const origin = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const metadata = {
  ...copy,
  ...(origin
    ? {
        metadataBase: new URL("https://" + origin),
        alternates: { canonical: "/" },
      }
    : {}),
  openGraph: {
    ...copy,
    type: "website",
    images: [{ url: "/social.jpg", width: 1200, height: 630, alt: copy.title }],
  },
  twitter: { card: "summary_large_image", ...copy, images: ["/social.jpg"] },
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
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
