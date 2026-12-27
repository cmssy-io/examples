"use client";
import { useState } from "react";
const trends = [
  {
    label: "Monthly revenue",
    points: [26, 31, 29, 33, 39, 37, 42, 45, 43, 47, 51, 58],
    prefix: "$",
    suffix: "k",
  },
  {
    label: "Subscribers",
    points: [300, 320, 350, 380, 375, 400, 410, 461, 505, 556, 590, 616],
    prefix: "",
    suffix: "",
  },
  {
    label: "Churn",
    points: [6, 5.2, 5.4, 4.5, 4.1, 4.4, 3.8, 4, 3.3, 3, 2.4, 2.1],
    prefix: "",
    suffix: "%",
  },
];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const faq = [
  {
    question: "Can I explore the dashboard first?",
    answer:
      "Yes. Switch metrics and select a month to inspect sample subscription data. No account is needed.",
  },
  {
    question: "How is churn calculated?",
    answer:
      "Monthly customer churn is the number of customers lost during a month divided by the number at the start of that month.",
  },
];
type Props = {
  brand?: string;
  headline?: string;
  intro?: string;
  signup?: string;
  monthly?: number;
  annual?: number;
  questions?: { question?: string; answer?: string }[];
};
export default function Pulse({
  brand,
  headline,
  intro,
  signup,
  monthly,
  annual,
  questions,
}: Props) {
  const [metric, set] = useState(0),
    [month, choose] = useState(11),
    [year, toggle] = useState(false);
  const { points, prefix, suffix } = trends[metric];
  const value = (n: number) => prefix + n + suffix;
  const x = (i: number) => 20 + i * 80;
  const y = (n: number) =>
    195 -
    (165 * (n - Math.min(...points))) /
      (Math.max(...points) - Math.min(...points));
  const path = points
    .map((n, i) => (i ? "L" : "M") + x(i) + " " + y(n))
    .join(" ");
  const link = signup?.startsWith("https://") ? signup : null;
  return (
    <>
      <header>
        <a className="brand" href="#top">
          <i />
          {brand || "Pulse"}
        </a>
        <nav>
          <a href="#demo">Product</a>
          <a href="#pricing">Pricing</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="pill" href={link || "#demo"}>
          {link ? "Get started" : "Try demo"} ↗
        </a>
      </header>
      <main id="top">
        <section className="hero">
          <small>● Subscription analytics</small>
          <h1>
            {headline || (
              <>
                Know what moves
                <br />
                your <em>revenue.</em>
              </>
            )}
          </h1>
          <p>
            {intro ||
              "Track recurring revenue, new customers and churn. See how each month compares in one interactive dashboard."}
          </p>
          <a className="pill" href="#demo">
            Explore dashboard ↓
          </a>
          <a href="#pricing">View pricing →</a>
        </section>
        <section id="demo">
          <div className="toolbar">
            <strong>Overview</strong>
            <small>Demo data / {months[month]}</small>
          </div>
          <div className="metrics">
            {trends.map(({ label, points, prefix, suffix }, i) => (
              <button
                key={label}
                aria-pressed={metric === i}
                onClick={() => set(i)}
              >
                {label}
                <b>
                  {prefix}
                  {points[month]}
                  {suffix}
                </b>
              </button>
            ))}
          </div>
          <svg
            viewBox="0 0 920 220"
            role="img"
            aria-label={trends[metric].label + " by month"}
          >
            <defs>
              <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#9385ff" stopOpacity=".45" />
                <stop offset="1" stopColor="#9385ff" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[40, 90, 140, 190].map((n) => (
              <path
                key={n}
                d={"M0 " + n + "h920"}
                stroke="#ffffff20"
                strokeDasharray="5 6"
              />
            ))}
            <path d={path + " V220 H20 Z"} fill="url(#wash)" />
            <path
              d={path}
              fill="none"
              stroke="#b3a5ff"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <circle
              cx={x(month)}
              cy={y(points[month])}
              r="9"
              stroke="#fff"
              strokeWidth="3"
              fill="#8062ff"
            />
          </svg>
          <div className="months">
            {months.map((m, i) => (
              <button
                key={m}
                aria-label={m + " " + value(points[i])}
                aria-pressed={i === month}
                onClick={() => choose(i)}
              >
                {m}
              </button>
            ))}
          </div>
        </section>
        <section id="pricing">
          <h2>One plan. All metrics.</h2>
          <p>Unlimited reports and seats for your team.</p>
          <div className="switch">
            {["Monthly", "Yearly"].map((s, i) => (
              <button
                key={s}
                onClick={() => toggle(Boolean(i))}
                aria-pressed={Boolean(i) === year}
              >
                {s}
              </button>
            ))}
          </div>
          <h2 aria-live="polite">
            ${year ? (annual ?? 290) : (monthly ?? 29)}{" "}
            <small>/{year ? "year" : "month"}</small>
          </h2>
          <a className="pill" href={link || "#demo"}>
            {link ? "Start now" : "Try the demo"} ↗
          </a>
        </section>
        <section id="faq">
          <h2>Questions</h2>
          {(questions?.length ? questions : faq).map((q) => (
            <details key={q.question}>
              <summary>{q.question}</summary>
              <p>{q.answer}</p>
            </details>
          ))}
        </section>
      </main>
    </>
  );
}
