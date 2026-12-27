"use client";
import Image from "next/image";
import { useRef, useState } from "react";
import { order } from "@/lib/order";
type Product = {
  id: string;
  name: string;
  image: string;
  price: number;
  detail: string;
};
type Props = {
  preview?: boolean;
  brand?: string;
  title?: string;
  intro?: string;
  hero?: string | null;
  pickup?: string;
  products?: Product[];
};
const sample = [
  {
    id: "oak",
    name: "N° 01 Stool",
    price: 16500,
    image: "/10.webp",
    detail: "Solid white oak, brushed by hand. 42 × 32 × 46 cm.",
  },
  {
    id: "bell",
    name: "Bell Pendants",
    price: 42500,
    image: "/15.webp",
    detail: "Three spun brass shades with adjustable drops. 24 cm diameter.",
  },
  {
    id: "linen",
    name: "Linen Chair",
    price: 38000,
    image: "/4.webp",
    detail: "Tufted linen over a painted hardwood frame. 54 × 60 × 91 cm.",
  },
  {
    id: "clay",
    name: "Clay Sofa",
    price: 149000,
    image: "/9.webp",
    detail:
      "A low profile with deep seats and woven upholstery. 208 × 92 × 74 cm.",
  },
];
const money = (n: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 0,
  }).format(n / 100);
export default function Store({
  brand,
  title,
  intro,
  hero,
  pickup,
  preview,
  products,
}: Props) {
  const demo = preview || !products?.length;
  const catalog = products?.length ? products : sample;
  const [slide, show] = useState(0);
  const [bag, update] = useState<Record<string, number>>({});
  const [item, select] = useState<Product | null>(null);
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
    select(product);
    pay(false);
    fail("");
    confirm("");
    dialog.current?.showModal();
  }
  const covers = [hero || "/3.webp", "/1.webp", "/12.webp"];
  const name = brand || "Forma";
  return (
    <>
      <header>
        <nav>
          <a href="#collection">Shop</a>
          <a href="#studio">Our studio</a>
        </nav>
        <a className="logo" href="#home">
          {name}.
        </a>
        <button onClick={() => open()}>
          Bag ({count}){" "}
          <svg
            width="20"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden
          >
            <path d="M4 7h16l1 15H3zM8 9V6a4 4 0 0 1 8 0v3" />
          </svg>
        </button>
      </header>
      <main id="home">
        <section className="cover">
          <Image src={covers[slide]} alt="" fill priority unoptimized />
          <div className="copy">
            <small>Collection / 0{slide + 1}</small>
            <h1>{title || "Room to live."}</h1>
            <p>
              {intro ||
                "Furniture and lighting for unhurried mornings, long dinners and everything in between."}
            </p>
            <a className="cta" href="#collection">
              Shop collection <span>↗</span>
            </a>
          </div>
          <div className="slides">
            <button
              aria-label="Previous room"
              onClick={() => show((slide + 2) % 3)}
            >
              ←
            </button>
            <button
              aria-label="Next room"
              onClick={() => show((slide + 1) % 3)}
            >
              →
            </button>
          </div>
        </section>
        <section id="collection">
          <h2>
            Selected pieces <sup>({catalog.length})</sup>
          </h2>
          <div className="grid">
            {catalog.map((p) => (
              <button className="product" key={p.id} onClick={() => open(p)}>
                <span className="photo">
                  {p.image && (
                    <Image src={p.image} alt={p.name} fill unoptimized />
                  )}
                  <b>+</b>
                </span>
                <strong>{p.name}</strong>
                {money(p.price)}
              </button>
            ))}
          </div>
        </section>
        <section id="studio">
          <Image
            src="/1.webp"
            width={760}
            height={500}
            unoptimized
            alt="Sunlit living space with a leather armchair"
          />
          <div>
            <small>Our studio</small>
            <h2>{name}.</h2>
            <p>
              We choose pieces for how they feel in daily use. A seat that pulls
              up to any table. Soft light at the end of the day.
            </p>
            <p>{pickup || "Studio collection by appointment."}</p>
          </div>
        </section>
      </main>
      <dialog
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
                alt={item.name}
              />
            )}
            <h2>{item.name}</h2>
            <p>{item.detail}</p>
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
                {checkout ? (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (pending) return;
                      wait(true);
                      fail("");
                      try {
                        const result = demo
                          ? { number: "sample", error: undefined }
                          : await order(
                              lines.map((p) => ({
                                id: p.id,
                                quantity: bag[p.id],
                              })),
                              String(
                                new FormData(e.currentTarget).get("email"),
                              ),
                              total,
                            );
                        if (result.number) {
                          confirm(result.number);
                          update({});
                        } else fail(result.error || "Please check your order.");
                      } catch {
                        fail("Check with the store before trying again.");
                      } finally {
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
                    <button className="cta" disabled={pending}>
                      {pending
                        ? "Placing order…"
                        : demo
                          ? "Finish demo"
                          : "Place pickup order"}
                    </button>
                  </form>
                ) : (
                  <button className="cta" onClick={() => pay(true)}>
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
