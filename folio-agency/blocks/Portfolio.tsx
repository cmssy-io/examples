"use client";
import Image from "next/image";
import { useState, useRef } from "react";
const examples = [
  {
    title: "Off Pace",
    category: "Campaign",
    image: "/20.webp",
    story:
      "A running campaign built around the instant both feet leave the ground. We paired suspended product photography with a single streak of orange across posters, social and retail.",
  },
  {
    title: "Sola",
    category: "Packaging",
    image: "/23.webp",
    story:
      "For a botanical oil, we let light do most of the work. Amber glass, a restrained label and shadows cast by a single palm leaf shaped the launch.",
  },
  {
    title: "Signal Festival",
    category: "Identity",
    image: "/24.webp",
    story:
      "We translated the collision of sound and colour into a fluid identity. Each performance has a different crop, from square ticket stubs to panoramic stage graphics.",
  },
  {
    title: "Still Life",
    category: "Packaging",
    image: "/17.webp",
    story:
      "A reusable bottle designed to sit quietly on the desk. A single green finish runs from lid to base, repeated on a paper sleeve with a blind emboss.",
  },
];
type Project = (typeof examples)[number];
type Props = {
  name?: string;
  city?: string;
  intro?: string;
  email?: string;
  about?: string;
  work?: Project[];
};
export default function Portfolio({
  name,
  city,
  intro,
  email,
  about,
  work,
}: Props) {
  const projects = work?.length ? work : examples;
  const [filter, pick] = useState("All"),
    [index, set] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = projects[index] || projects[0];
  const contact =
    email && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email)
      ? email
      : "hello@example.com";
  return (
    <>
      <header>
        <a href="#work" className="mark" aria-label="Selected projects">
          ✳
        </a>
        <span>
          Independent design studio
          <br />
          {city || "Warsaw, Poland"}
        </span>
        <nav>
          <a href="#work">Work</a>
          <a href="#about">Studio</a>
          <a href="#contact">Contact ↘</a>
        </nav>
      </header>
      <main>
        <div className="intro">
          <h1>{name || "Folio."}</h1>
          <p>
            {intro ||
              "We design identities, packaging and campaigns for brands with a point of view."}
          </p>
        </div>
        <section id="work">
          <div className="bar">
            <h2>
              Selected work <sup>({projects.length})</sup>
            </h2>
            <div className="tabs">
              {[
                "All",
                ...new Set(
                  projects.map((p) => p.category).filter((c) => c !== "All"),
                ),
              ].map((c) => (
                <button
                  key={c}
                  aria-pressed={filter === c}
                  onClick={() => pick(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="grid">
            {projects.map((p, i) =>
              filter === "All" || p.category === filter ? (
                <button
                  className="project"
                  key={p.title + i}
                  onClick={() => {
                    set(i);
                    dialog.current?.showModal();
                  }}
                >
                  <span>
                    {p.image && (
                      <Image
                        fill
                        unoptimized
                        priority={i < 2}
                        src={p.image}
                        alt={p.title}
                      />
                    )}
                    <b>↗</b>
                  </span>
                  <strong>{p.title}</strong>
                  {p.category}
                </button>
              ) : null,
            )}
          </div>
        </section>
        <section id="about">
          <small>Studio / {city || "Warsaw"}</small>
          <p>
            {about ||
              "We work in small teams, from the first pencil sketch to the last print proof. Every project starts with a conversation between the founder and the designer."}
          </p>
        </section>
      </main>
      <footer id="contact">
        <small>Have a project in mind?</small>
        <a href={"mailto:" + contact}>{contact} ↗</a>
      </footer>
      <dialog ref={dialog} aria-label={current.title}>
        <button
          className="close"
          aria-label="Close"
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        {current.image && (
          <Image
            src={current.image}
            alt={current.title}
            width={600}
            height={360}
            unoptimized
          />
        )}
        <small>{current.category}</small>
        <h2>{current.title}</h2>
        <p>{current.story}</p>
        {projects.length > 1 && (
          <button
            onClick={() => {
              set((index + 1) % projects.length);
              dialog.current?.scrollTo(0, 0);
            }}
          >
            Next project →
          </button>
        )}
      </dialog>
    </>
  );
}
