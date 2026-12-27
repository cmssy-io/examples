"use client";
import { useEffect } from "react";

// The visual editor can reorder, duplicate and delete sections without a navigation.
export function SectionLinks() {
  useEffect(() => {
    const root = document.getElementById("content");
    if (!root) return;
    let pending = location.hash.slice(1);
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
      // A streamed page can mount after this effect. Resolve the initial hash once.
      if (pending && location.hash.slice(1) !== pending) pending = "";
      if (pending && seen.has(pending)) {
        document.getElementById(pending)?.scrollIntoView();
        pending = "";
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
