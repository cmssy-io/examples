"use client";
import { completeRows, planPrice, signupUrl } from "@/lib/content";
import { useState, useId } from "react";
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
  heading?: string;
  eyebrow?: string;
  plan?: string;
  benefit?: string;
  brand?: string;
  headline?: string;
  intro?: string;
  signup?: string;
  monthly?: number;
  annual?: number;
  questions?: { question?: string; answer?: string }[];
};

const csv = [
  "Month,Revenue USD,Subscribers,Churn percent",
  ...months.map((m, i) =>
    [
      m,
      trends[0].points[i] * 1000,
      trends[1].points[i],
      trends[2].points[i],
    ].join(","),
  ),
].join("\n");
export function Hero({ brand, intro, headline, signup, eyebrow }: Props) {
  const link = signupUrl(signup);
  return (
    <>
      {" "}
      <header data-section="top">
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
      <section className="hero">
        <small>● {eyebrow || "Subscription analytics"}</small>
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
    </>
  );
}
export function Dashboard({ heading }: Props) {
  const [metric, set] = useState(0),
    [month, choose] = useState(11);
  const wash = useId();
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
  return (
    <section data-section="demo">
      <div className="toolbar">
        <strong>{heading || "Overview"}</strong>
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
          <linearGradient id={wash} x1="0" x2="0" y1="0" y2="1">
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
        <path d={path + " V220 H20 Z"} fill={`url(#${wash})`} />
        <path
          key={metric}
          className="trend"
          pathLength="1"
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
      <div className="report">
        <span aria-live="polite">
          {months[month]} · {trends[metric].label} {value(points[month])}{" "}
          {month > 0 && (
            <em>
              ({points[month] > points[month - 1] ? "+" : ""}
              {Number((points[month] - points[month - 1]).toFixed(2))}
              {suffix === "%" ? " pp" : suffix} vs {months[month - 1]})
            </em>
          )}
        </span>
        <a
          download="pulse-sample.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
        >
          Export CSV ↓
        </a>
      </div>
    </section>
  );
}
export function Pricing({ signup, monthly, annual, plan, benefit }: Props) {
  const [year, toggle] = useState(false);
  const monthPrice = planPrice(monthly, 29),
    yearPrice = planPrice(annual, 290);
  if (monthPrice === null || yearPrice === null)
    return (
      <section data-section="pricing">
        <h2>{plan || "Pricing"}</h2>
        <p role="status">Pricing is currently unavailable.</p>
      </section>
    );
  const saving =
    (Math.round(monthPrice * 100) * 12 - Math.round(yearPrice * 100)) / 100;
  const link = signupUrl(signup);
  return (
    <section data-section="pricing">
      <h2>{plan || "One plan. All metrics."}</h2>
      <p>{benefit || "Unlimited reports and seats for your team."}</p>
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
      <div className="amount" aria-live="polite">
        ${year ? yearPrice : monthPrice}{" "}
        <small>/{year ? "year" : "month"}</small>
      </div>
      {year && saving > 0 && <p>Save ${saving} per year</p>}
      <a className="pill" href={link || "#demo"}>
        {link ? "Start now" : "Try the demo"} ↗
      </a>
    </section>
  );
}
export function Questions({ questions, heading }: Props) {
  const list = completeRows(questions ?? faq, "question", "answer");
  if (!list.length) return null;
  return (
    <section data-section="faq">
      <h2>{heading || "Questions"}</h2>
      {list.map((q, i) => (
        <details key={i + ":" + q.question}>
          <summary>{q.question}</summary>
          <p>{q.answer}</p>
        </details>
      ))}
    </section>
  );
}
export function Pulse(props: Props) {
  return (
    <>
      <Hero {...props} />
      <Dashboard />
      <Features />
      <Pricing {...props} />
      <Questions {...props} />
    </>
  );
}
export function Features({
  items,
}: {
  items?: { title?: string; detail?: string }[];
}) {
  const list =
    items === undefined
      ? [
          {
            title: "Is revenue keeping up?",
            detail:
              "Compare subscriber growth against recurring revenue. A widening gap can signal a change in plan mix.",
          },
          {
            title: "Where did churn turn?",
            detail:
              "Select a month to see the change in percentage points since the previous one.",
          },
          {
            title: "Take it to your team",
            detail:
              "Export a full year of sample data to CSV. Open the file in Sheets, Excel or Numbers.",
          },
        ]
      : completeRows(items, "title", "detail");
  if (!list.length) return null;
  return (
    <section className="features">
      {list.map((x, i) => (
        <article key={i}>
          <small>0{i + 1} /</small>
          <h2>{x.title}</h2>
          <p>{x.detail}</p>
        </article>
      ))}
    </section>
  );
}
