"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useBag } from "./use-bag";
import { maxTotal } from "@/lib/catalog";
import { pickupOrder } from "@/lib/pickup";
type Product = {
  category: string;
  id: string;
  name: string;
  image: string;
  imageAlt?: string;
  price: number;
  detail: string;
};
type Props = {
  preview?: boolean;
  scope?: string;
  invalid?: boolean;
  heading?: string;
  pickup?: string;
  products?: Product[];
};
const sample: Product[] = [
  {
    category: "Seating",
    id: "oak",
    name: "N° 01 Stool",
    price: 16500,
    image: "/10.webp",
    imageAlt: "Pale wood stool with a square seat",
    detail: "Solid white oak, brushed by hand. 42 × 32 × 46 cm.",
  },
  {
    category: "Lighting",
    id: "bell",
    name: "Bell Pendants",
    price: 42500,
    image: "/15.webp",
    imageAlt: "Cluster of brass pendant lights",
    detail: "Three spun brass shades with adjustable drops. 24 cm diameter.",
  },
  {
    category: "Seating",
    id: "linen",
    name: "Linen Chair",
    price: 38000,
    image: "/4.webp",
    imageAlt: "White chair with a tufted back",
    detail: "Tufted linen over a painted hardwood frame. 54 × 60 × 91 cm.",
  },
  {
    category: "Sofas",
    id: "clay",
    name: "Clay Sofa",
    price: 149000,
    image: "/9.webp",
    imageAlt: "Orange sofa with a pink cushion",
    detail:
      "A low profile with deep seats and woven upholstery. 208 × 92 × 74 cm.",
  },
  {
    id: "local-7",
    name: "Reed Floor Lamp",
    price: 29000,
    category: "Lighting",
    detail: "Adjustable steel shade, matte black stem. Height 152 cm.",
    image: "/7.webp",
    imageAlt: "Black floor lamp with an angled shade",
  },
  {
    id: "local-6",
    name: "Harbor Sofa",
    price: 185000,
    category: "Sofas",
    detail: "Deep cushions with washable linen covers. 220 × 98 × 82 cm.",
    image: "/6.webp",
    imageAlt: "Grey sofa with blue cushions",
  },
  {
    id: "local-13",
    name: "Frame Chair",
    price: 49000,
    category: "Seating",
    detail: "Oiled timber frame with a woven seat. 48 × 52 × 83 cm.",
    image: "/13.webp",
    imageAlt: "Wooden chair with a circular cutout in the backrest",
  },
  {
    id: "local-8",
    name: "Cone Pendant",
    price: 17500,
    category: "Lighting",
    detail: "Spun aluminium with a porcelain white finish. 36 cm diameter.",
    image: "/8.webp",
    imageAlt: "White conical pendant against a teal wall",
  },
];
const money = (n: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
  }).format(n / 100);
export default function Store({
  heading,
  pickup,
  preview,
  products,
  scope = "demo",
  invalid,
}: Props) {
  const demo = preview || products === undefined;
  const catalog = products ?? sample;
  const [blockId, setBlockId] = useState("");
  const submitting = useRef(false);
  const storageKey = JSON.stringify(["forma-bag-v2", scope, blockId, demo]);
  const [selectedCategory, filter] = useState("All");
  const category = catalog.some((p) => p.category === selectedCategory)
    ? selectedCategory
    : "All";
  const [sort, sortBy] = useState("featured");
  const visible = catalog.filter(
    (p) => category === "All" || p.category === category,
  );
  if (sort !== "featured")
    visible.sort((a, b) =>
      sort === "low" ? a.price - b.price : b.price - a.price,
    );
  const [bag, update] = useBag(catalog.map((p) => p.id).join(","), storageKey);
  const [itemId, select] = useState<string>();
  const item = catalog.find((p) => p.id === itemId);
  const [checkout, pay] = useState(false),
    [pending, wait] = useState(false);
  const [error, fail] = useState(""),
    [receipt, confirm] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const lines = catalog.filter((p) => bag[p.id] > 0);
  const count = lines.reduce((n, p) => n + bag[p.id], 0);
  const total = lines.reduce((n, p) => n + p.price * bag[p.id], 0);
  function change(id: string, delta: number) {
    update((b) => ({
      ...b,
      [id]: Math.max(0, Math.min(20, (b[id] || 0) + delta)),
    }));
  }
  function open(product: Product | null = null) {
    if (product)
      history.replaceState(
        null,
        "",
        "#piece-" + encodeURIComponent(product.id),
      );
    else clearHash();
    select(product?.id);
    pay(false);
    fail("");
    confirm("");
    dialog.current?.showModal();
  }
  useEffect(() => {
    function restore() {
      const match = catalog.find(
        (p) => location.hash === "#piece-" + encodeURIComponent(p.id),
      );
      if (match && !dialog.current?.open) {
        select(match.id);
        dialog.current?.showModal();
      }
    }
    if (itemId && !item) dialog.current?.close();
    restore();
    window.addEventListener("hashchange", restore);
    return () => window.removeEventListener("hashchange", restore);
  }, [catalog, itemId, item]);
  function clearHash() {
    if (location.hash.startsWith("#piece-"))
      history.replaceState(
        null,
        "",
        location.pathname + location.search + "#collection",
      );
  }
  return (
    <>
      <section
        data-section="collection"
        ref={(node) => {
          if (node)
            setBlockId(
              node.closest("[data-block-id]")?.getAttribute("data-block-id") ||
                "sample",
            );
        }}
      >
        {invalid && (
          <p role="status">
            Some pieces are unavailable. Check product names, unique record IDs
            and prices in Cmssy.
          </p>
        )}
        {!catalog.length && !invalid && (
          <p>No pieces are currently available.</p>
        )}
        <h2>
          {heading || "Selected pieces"}{" "}
          <sup aria-live="polite">({visible.length})</sup>
        </h2>
        <div className="tools">
          <div className="filters">
            {[
              "All",
              ...new Set(
                catalog.map((p) => p.category).filter((c) => c !== "All"),
              ),
            ].map((c) => (
              <button
                key={c}
                aria-pressed={category === c}
                onClick={() => filter(c)}
              >
                {c}
              </button>
            ))}
          </div>
          <select
            aria-label="Sort pieces"
            value={sort}
            onChange={(e) => sortBy(e.target.value)}
          >
            <option value="featured">Featured</option>
            <option value="low">Price ↑</option>
            <option value="high">Price ↓</option>
          </select>
          <button
            className={count ? "bag filled" : "bag"}
            onClick={() => open()}
          >
            Bag ({count})
          </button>
        </div>
        <div className="grid">
          {visible.map((p) => (
            <button className="product" key={p.id} onClick={() => open(p)}>
              <span className="photo">
                {p.image && (
                  <Image
                    src={p.image}
                    alt={p.imageAlt ?? ""}
                    fill
                    sizes="(max-width:720px) 45vw,22vw"
                  />
                )}
                <b aria-hidden>+</b>
              </span>
              <strong>{p.name}</strong>
              {money(p.price)}
            </button>
          ))}
        </div>
      </section>
      <dialog
        onClose={clearHash}
        ref={dialog}
        aria-label={item?.name || "Shopping bag"}
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <button
          className="close"
          disabled={pending}
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        {item ? (
          <>
            {item.image && (
              <Image
                src={item.image}
                width={460}
                height={320}
                unoptimized
                alt={item.imageAlt ?? item.name}
              />
            )}
            <small>{item.category}</small>
            <h2>{item.name}</h2>
            <p>{item.detail}</p>
            <details>
              <summary>Collection &amp; care</summary>
              <p>
                {pickup || "Studio collection by appointment."} Dust with a soft
                dry cloth and avoid abrasive cleaners.
              </p>
            </details>
            <button
              className="cta"
              disabled={!item.id || !(item.price > 0) || bag[item.id] >= 20}
              onClick={() => {
                change(item.id, 1);
                open();
              }}
            >
              Add to bag <span>{money(item.price)}</span>
            </button>
          </>
        ) : receipt ? (
          <>
            <h2>{demo ? "Demo complete" : "Order received"}</h2>
            <p>
              {demo
                ? "No order was placed or payment taken."
                : "Pickup order " + receipt}
            </p>
          </>
        ) : (
          <>
            <h2>{checkout ? "Studio pickup" : "Your bag"}</h2>
            {!count ? (
              <a href="#collection" onClick={() => dialog.current?.close()}>
                Your bag is empty. Browse pieces ↗
              </a>
            ) : (
              <>
                {lines.map((p) => (
                  <div key={p.id} className="row">
                    {p.name}
                    <div>
                      {!checkout && (
                        <button
                          aria-label={"Decrease " + p.name}
                          onClick={() => change(p.id, -1)}
                        >
                          −
                        </button>
                      )}
                      {bag[p.id]}
                      {!checkout && (
                        <button
                          aria-label={"Increase " + p.name}
                          disabled={bag[p.id] >= 20}
                          onClick={() => change(p.id, 1)}
                        >
                          +
                        </button>
                      )}
                    </div>
                    {money(p.price * bag[p.id])}
                  </div>
                ))}
                <p>Total {money(total)}</p>
                {total > maxTotal && (
                  <p role="alert">
                    This bag exceeds the checkout limit. Reduce the quantities.
                  </p>
                )}
                {checkout ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (submitting.current) return;
                      submitting.current = true;
                      wait(true);
                      fail("");
                      try {
                        const result = demo
                          ? { number: "sample", error: undefined }
                          : await pickupOrder(
                              storageKey,
                              lines.map((p) => ({
                                id: p.id,
                                quantity: bag[p.id],
                              })),
                              String(
                                new FormData(e.currentTarget).get("email"),
                              ),
                              total,
                            );
                        if ("number" in result && result.number) {
                          confirm(result.number);
                          if (demo) update({});
                        } else fail(result.error || "Please check your order.");
                      } catch {
                        fail("Check with the store before trying again.");
                      } finally {
                        submitting.current = false;
                        wait(false);
                      }
                    }}
                  >
                    <p>
                      {demo
                        ? "Demo checkout. No payment or order will be processed."
                        : pickup || "Pay at pickup by appointment."}
                    </p>
                    {!demo && (
                      <label>
                        Email
                        <input
                          type="email"
                          name="email"
                          autoComplete="email"
                          required
                        />
                      </label>
                    )}
                    <p role="alert">{error}</p>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        fail("");
                        pay(false);
                      }}
                    >
                      ← Edit bag
                    </button>
                    <button
                      className="cta"
                      disabled={pending || total > maxTotal}
                    >
                      {pending
                        ? "Placing order…"
                        : demo
                          ? "Finish demo"
                          : "Place pickup order"}
                    </button>
                  </form>
                ) : (
                  <button
                    className="cta"
                    disabled={total > maxTotal}
                    onClick={() => pay(true)}
                  >
                    Checkout →
                  </button>
                )}
              </>
            )}
          </>
        )}
      </dialog>
    </>
  );
}
