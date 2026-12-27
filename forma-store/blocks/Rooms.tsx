"use client";
import Image from "next/image";
import { useState } from "react";
export function Rooms({
  brand,
  title,
  intro,
  hero,
  second,
  third,
  heroAlt,
  secondAlt,
  thirdAlt,
}: {
  brand?: string;
  title?: string;
  intro?: string;
  hero?: string | null;
  second?: string | null;
  third?: string | null;
  heroAlt?: string;
  secondAlt?: string;
  thirdAlt?: string;
}) {
  const [slide, show] = useState(0);
  const covers = [hero || "/3.webp", second || "/1.webp", third || "/12.webp"];
  const descriptions = [
    hero
      ? heroAlt
      : "Tan sofa beside floor-to-ceiling windows overlooking trees",
    second
      ? secondAlt
      : "Sunlit living room with armchairs and a brown leather sofa",
    third
      ? thirdAlt
      : "Cream sectional sofa and a round coffee table in a neutral room",
  ];
  const name = brand || "Forma";
  return (
    <>
      {" "}
      <header data-section="home">
        <nav>
          <a href="#collection">Shop</a>
          <a href="#studio">Our studio</a>
        </nav>
        <a className="logo" href="#home">
          {name.endsWith(".") ? name : name + "."}
        </a>
        <a href="#collection">Collection ↓</a>
      </header>
      <section className="cover">
        <Image
          key={slide}
          src={covers[slide]}
          alt={descriptions[slide] ?? ""}
          fill
          fetchPriority="high"
          loading="eager"
          sizes="100vw"
        />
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
          <button aria-label="Next room" onClick={() => show((slide + 1) % 3)}>
            →
          </button>
        </div>
      </section>
    </>
  );
}
export function Studio({
  brand,
  pickup,
  story,
  image,
  imageAlt,
}: {
  brand?: string;
  pickup?: string;
  story?: string;
  image?: string | null;
  imageAlt?: string;
}) {
  return (
    <section data-section="studio">
      <Image
        src={image || "/1.webp"}
        width={760}
        height={500}
        unoptimized
        alt={
          imageAlt ??
          (image
            ? ""
            : "Sunlit living room with armchairs and a brown leather sofa")
        }
      />
      <div>
        <small>Our studio</small>
        <h2>{(brand || "Forma").replace(/\.+$/, "")}.</h2>
        <p>
          {story ||
            "We choose pieces for how they feel in daily use. A seat that pulls up to any table. Soft light at the end of the day."}
        </p>
        <p>{pickup || "Studio collection by appointment."}</p>
      </div>
    </section>
  );
}
