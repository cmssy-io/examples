import type { ReactNode } from "react";
import { splitLocaleFromPath } from "@/lib/locale-path";
import { resolveSiteLocales } from "@/services/site";
import { Journal } from "@/components/journal";
import "@/styles/globals.css";

// The edit route is its own segment, so it needs its own root layout - the
// public one below app/[[...path]] does not apply here. Like that one it
// renders no layout regions; the editor still edits the page's body blocks.
export default async function EditLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ path?: string[] }>;
}) {
  const { path } = await params;
  const locales = await resolveSiteLocales();
  const { locale, path: segments } = splitLocaleFromPath(path, locales);

  return (
    <html lang={locale}>
      <body>
        <Journal editing locale={locale} site={locales} segments={segments}>
          {children}
        </Journal>
      </body>
    </html>
  );
}
