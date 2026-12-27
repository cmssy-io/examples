"use client";
export default function PageError({ reset }: { reset: () => void }) {
  return (
    <main style={{ padding: 60 }}>
      <h1>We could not load this page.</h1>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
