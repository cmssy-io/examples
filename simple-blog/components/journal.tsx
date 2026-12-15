import type { ReactNode } from "react";
import Link from "next/link";
import { localizedPath, type SiteLocales } from "@/lib/locale-path";

function Emblem() {
  return (
    <svg viewBox="0 0 42 42" width="38" height="38" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <path
          key={i}
          d="M19 1h6l-2 14h-5z"
          fill="currentColor"
          transform={"rotate(" + i * 36 + " 21 21)"}
        />
      ))}
    </svg>
  );
}

export function Journal({
  children,
  locale,
  site,
  segments,
}: {
  children: ReactNode;
  locale: string;
  site: SiteLocales;
  segments: string[];
}) {
  const index = localizedPath("/blog", locale, site.defaultLocale);
  const article = segments.length > 1;
  const pl = locale === "pl";
  return (
    <div id="top" className="journal" data-view={article ? "story" : "index"}>
      <header className="masthead">
        <Link href={index} className="wordmark">
          <Emblem />
          cmssy<span>Journal</span>
        </Link>
        {site.locales.length > 1 && (
          <nav aria-label={pl ? "Język" : "Language"} className="languages">
            {site.locales.map((code) => (
              <Link
                key={code}
                hrefLang={code}
                lang={code}
                aria-current={code === locale ? "page" : undefined}
                href={localizedPath(
                  segments.map(encodeURIComponent).join("/"),
                  code,
                  site.defaultLocale,
                )}
              >
                {code.toUpperCase()}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <main>
        {article && (
          <Link className="back" href={index}>
            <span aria-hidden>←</span>{" "}
            {pl ? "Wszystkie artykuły" : "All articles"}
          </Link>
        )}
        {children}
      </main>
      <footer className="colophon">
        <Link href={index}>
          <Emblem />
          cmssy Journal
        </Link>
        <a href="#top">
          {pl ? "Na górę" : "Back to top"} <span aria-hidden>↑</span>
        </a>
      </footer>
    </div>
  );
}
