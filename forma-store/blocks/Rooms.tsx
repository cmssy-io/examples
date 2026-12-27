"use client";
import Image from "next/image";
import { useState } from "react";
export function Rooms({
  brand,
  title,
  intro,
  hero,
}: {
  brand?: string;
  title?: string;
  intro?: string;
  hero?: string | null;
}) {
  const [slide, show] = useState(0);
  const covers = [hero || "/3.webp", "/1.webp", "/12.webp"];
  const name = brand || "Forma";
  return (
    <>
      {" "}
      <header id="home">
        <nav>
          <a href="#collection">Shop</a>
          <a href="#studio">Our studio</a>
        </nav>
        <a className="logo" href="#home">
          {name}.
        </a>
        <a href="#collection">Collection ↓</a>
      </header>
      <section className="cover">
        <Image
          key={slide}
          src={covers[slide]}
          alt=""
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
}: {
  brand?: string;
  pickup?: string;
  story?: string;
  image?: string | null;
}) {
  return (
    <section id="studio">
      <Image
        src={image || "/1.webp"}
        width={760}
        height={500}
        unoptimized
        alt="Sunlit living space with a leather armchair"
      />
      <div>
        <small>Our studio</small>
        <h2>{brand || "Forma"}.</h2>
        <p>
          {story ||
            "We choose pieces for how they feel in daily use. A seat that pulls up to any table. Soft light at the end of the day."}
        </p>
        <p>{pickup || "Studio collection by appointment."}</p>
      </div>
    </section>
  );
}
