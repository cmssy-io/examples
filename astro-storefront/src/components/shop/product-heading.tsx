"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./product-detail.module.css";

// Only the public demo host may send a transient copy preview. This is separate
// from authenticated editor sessions and never changes the cart or catalog.
const demoOrigin = "https://www.cmssy.com";
type Copy = { title: string; description: string };

export function readDemoCopy(event: MessageEvent, parent: Window, sku: string): Copy | null {
  const { data, source, origin } = event;
  if (
    source !== parent || origin !== demoOrigin ||
    data?.type !== "cmssy:demo:copy" || !sku || data.sku !== sku ||
    typeof data.title !== "string" || !data.title.trim() || data.title.length > 100 ||
    typeof data.description !== "string" || data.description.length > 320
  ) return null;
  return { title: data.title, description: data.description };
}

export function ProductHeading({ sku, title }: { sku: string; title: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [copy, setCopy] = useState<Copy | null>(null);

  useEffect(() => {
    if (window.parent === window || location.hash !== "#cmssy-demo") return;
    function receive(event: MessageEvent) {
      const next = readDemoCopy(event, window.parent, sku);
      if (next) setCopy(next);
    }
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "cmssy:demo:ready", sku }, demoOrigin);
    return () => window.removeEventListener("message", receive);
  }, [sku]);

  useEffect(() => {
    const main = heading.current?.closest(".shop-main");
    if (!copy || !main) return;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(main.getBoundingClientRect().height);
      window.parent.postMessage({ type: "cmssy:demo:applied", sku, height }, demoOrigin);
    });
    observer.observe(main);
    return () => observer.disconnect();
  }, [copy, sku]);

  return (
    <>
      <h1 ref={heading} className={styles.title} data-demo-copy={copy ? "" : undefined}>
        {copy?.title ?? title}
      </h1>
      {copy?.description && <p className={styles.previewText}>{copy.description}</p>}
    </>
  );
}
