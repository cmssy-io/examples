"use client";
import { useEffect } from "react";

// The visual editor can reorder, duplicate and delete sections without a navigation.
export function SectionLinks() {
  useEffect(() => {
    const root = document.getElementById("content");
    if (!root) return;
    const sync = () => {
      const seen = new Set<string>();
      for (const node of root.querySelectorAll<HTMLElement>("[data-section]")) {
        const name = node.dataset.section;
        if (!name) continue;
        if (seen.has(name)) node.removeAttribute("id");
        else {
          node.id = name;
          seen.add(name);
        }
      }
      const skip = document.querySelector<HTMLAnchorElement>("a.skip");
      if (skip) skip.hash = seen.has("intro") ? "intro" : "content";
    };
    sync();
    const target = document.getElementById(location.hash.slice(1));
    if (target?.dataset.section) target.scrollIntoView();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
