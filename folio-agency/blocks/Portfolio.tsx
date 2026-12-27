"use client";
import Image from "next/image";
import { useState, useRef, useEffect } from "react";
import { contactEmail, cleanText } from "@/lib/content";
const examples = [
  {
    title: "Off Pace",
    brief:
      "Give a lightweight trainer a visual identity built around movement.",
    scope: "Launch posters, retail graphics and social crops.",
    wordmark: "OFF / PACE",
    category: "Campaign",
    image: "/20.webp",
    story:
      "A running campaign built around the instant both feet leave the ground. We paired suspended product photography with a single streak of orange across posters, social and retail.",
  },
  {
    title: "Sola",
    brief: "Introduce a botanical oil through a quiet, sunlit still life.",
    scope: "Label system, launch photography direction and packaging.",
    wordmark: "sola.",
    category: "Packaging",
    image: "/23.webp",
    story:
      "For a botanical oil, we let light do most of the work. Amber glass, a restrained label and shadows cast by a single palm leaf shaped the launch.",
  },
  {
    title: "Signal Festival",
    brief: "Unify an eclectic programme with a recognisable graphic language.",
    scope: "Identity, digital tickets and motion guidelines.",
    wordmark: "SIGNAL",
    category: "Identity",
    image: "/24.webp",
    story:
      "We translated the collision of sound and colour into a fluid identity. Each performance has a different crop, from square ticket stubs to panoramic stage graphics.",
  },
  {
    title: "Still Life",
    brief: "Make a daily hydration ritual feel at home on a desk.",
    scope: "Product finish, sleeve design and art direction.",
    wordmark: "still life",
    category: "Packaging",
    image: "/17.webp",
    story:
      "A reusable bottle designed to sit quietly on the desk. A single green finish runs from lid to base, repeated on a paper sleeve with a blind emboss.",
  },
];
type Project = Omit<
  (typeof examples)[number],
  "brief" | "wordmark" | "scope"
> & { alt?: string; brief?: string; scope?: string; wordmark?: string };
type Props = {
  name?: string;
  city?: string;
  intro?: string;
  email?: string;
  about?: string;
  work?: Project[];
};
export function DemoPortfolio() {
  return <Portfolio work={examples} email="hello@example.com" />;
}
export function Intro({ city, name, intro }: Props) {
  return (
    <>
      <header>
        <a href="#work" className="mark" aria-label="Selected projects">
          ✳
        </a>
        <span>
          Independent design studio
          <br />
          {cleanText(city) || "Warsaw, Poland"}
        </span>
        <nav>
          <a href="#work">Work</a>
          <a href="#about">Studio</a>
          <a href="#contact">Contact ↘</a>
        </nav>
      </header>
      <div className="intro" data-section="intro" tabIndex={-1}>
        <h1>{cleanText(name) || "Folio."}</h1>
        <p>
          {cleanText(intro) ||
            "We design identities, packaging and campaigns for brands with a point of view."}
        </p>
      </div>
    </>
  );
}
export function About({ city, about }: Props) {
  return (
    <section data-section="about" className="about">
      <small>Studio / {cleanText(city) || "Warsaw"}</small>
      <p>
        {cleanText(about) ||
          "We work in small teams, from the first pencil sketch to the last print proof. Every project starts with a conversation between the founder and the designer."}
      </p>
    </section>
  );
}
export function Contact({ email }: Props) {
  const contact = contactEmail(email);
  if (!contact) return null;
  return (
    <footer data-section="contact">
      <small>Have a project in mind?</small>
      <a href={"mailto:" + contact}>{contact} ↗</a>
    </footer>
  );
}
export default function Portfolio(props: Props) {
  return (
    <>
      <Intro {...props} />
      <Projects {...props} />
      <About {...props} />
      <Contact {...props} />
    </>
  );
}
export function Projects({ work }: Props) {
  const projects = work ?? [];
  if (!projects.length) return null;
  // Reset the selection when the editor replaces or reorders the collection.
  const identity = projects.map((p) => [p.title, p.category, p.image]);
  return <Gallery key={JSON.stringify(identity)} projects={projects} />;
}

function Gallery({ projects }: { projects: Project[] }) {
  const [filter, pick] = useState<string | null>(null);
  const [index, set] = useState<number | null>(null);
  const shown =
    filter === null ? projects : projects.filter((p) => p.category === filter);
  const current = index === null ? null : shown[index];
  const categories = [...new Set(projects.map((p) => p.category))];
  return (
    <>
      <section data-section="work">
        <div className="bar">
          <h2>
            Selected work <sup aria-live="polite">({shown.length})</sup>
          </h2>
          <div className="tabs" role="group" aria-label="Filter by discipline">
            <button
              type="button"
              aria-pressed={filter === null}
              onClick={() => pick(null)}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                aria-pressed={filter === c}
                onClick={() => pick(c)}
              >
                {c === "All" ? "Discipline: All" : c}
              </button>
            ))}
          </div>
        </div>
        <div className="grid">
          {shown.map((p, i) => (
            <button
              className="project"
              type="button"
              aria-haspopup="dialog"
              key={projects.indexOf(p)}
              data-serif={projects.indexOf(p) % 2 === 1}
              onClick={() => set(i)}
            >
              <span className="art">
                {p.image && (
                  <Image
                    fill
                    sizes="(max-width:760px) 92vw,45vw"
                    fetchPriority={i < 2 ? "high" : "auto"}
                    loading={i < 2 ? "eager" : "lazy"}
                    src={p.image}
                    alt=""
                  />
                )}
                {p.wordmark && (
                  <i
                    aria-hidden
                    className={p.wordmark.length > 24 ? "long" : undefined}
                  >
                    {p.wordmark}
                  </i>
                )}
                <b aria-hidden>↗</b>
              </span>
              <strong>{p.title}</strong>
              <em>{p.category}</em>
            </button>
          ))}
        </div>
      </section>
      {current && (
        <CaseStudy
          current={current}
          close={() => set(null)}
          next={
            shown.length > 1
              ? () => set((i) => ((i ?? 0) + 1) % shown.length)
              : undefined
          }
        />
      )}
    </>
  );
}

function CaseStudy({
  current,
  close,
  next,
}: {
  current: Project;
  close: () => void;
  next?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    dialog.current?.scrollTo(0, 0);
  }, [current]);
  return (
    <dialog
      ref={dialog}
      aria-label={current.title}
      onClose={(event) => {
        if (!event.currentTarget.open) close();
      }}
    >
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
          alt={current.alt ?? current.title}
          width={600}
          height={360}
          sizes="(max-width:760px) 92vw,45vw"
        />
      )}
      <small>{current.category}</small>
      <h2 ref={title} tabIndex={-1}>
        {current.title}
      </h2>
      {current.brief && (
        <>
          <h3>Brief</h3>
          <p>{current.brief}</p>
        </>
      )}
      {current.story && (
        <>
          <h3>Direction</h3>
          <p>{current.story}</p>
        </>
      )}
      {current.scope && (
        <>
          <h3>Deliverables</h3>
          <p>{current.scope}</p>
        </>
      )}
      {next && (
        <button type="button" onClick={next}>
          Next project →
        </button>
      )}
    </dialog>
  );
}
