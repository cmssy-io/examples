const icons = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  back: "M20 12H4m7-7-7 7 7 7",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  close: "m5 5 14 14M19 5 5 19",
  search: "M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0",
  truck:
    "M2 17V5h12v12m0-9h4l4 5v4h-2M8 17h8m-14 0h2m4 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  box: "m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5",
  code: "M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 9v6m4-6v6m2-6v6m4-6v6",
  bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function Mark() {
  return (
    <svg
      aria-hidden="true"
      width="38"
      height="36"
      viewBox="0 0 38 36"
      fill="var(--accent)"
    >
      <path d="M19 0 36 9.5v17L19 36 2 26.5v-17z" />
      <path
        d="M10 24V13l9 7 9-7v11"
        stroke="white"
        fill="none"
        strokeWidth="3.5"
      />
    </svg>
  );
}
