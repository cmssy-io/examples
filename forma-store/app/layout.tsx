import type { ReactNode } from "react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/source-serif-4";
import "./site.css";
import { metadata } from "@/blocks/site";
export { metadata };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
