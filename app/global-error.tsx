"use client";

/** Last-resort boundary (root layout failed). Must render its own document and styles. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#07080a", color: "#f3f5f8", fontFamily: "ui-sans-serif, -apple-system, system-ui, sans-serif", textAlign: "center" }}>
        <title>Something went wrong · Callit</title>
        <main>
          <p style={{ fontSize: 56, fontWeight: 900, color: "#ffc940", margin: 0 }}>500</p>
          <h1 style={{ fontSize: 20, margin: "8px 0" }}>Callit hit a snag</h1>
          <p style={{ color: "#7c8595", fontSize: 14 }}>Your data is safe. Reload to try again.</p>
          <button onClick={() => retry()} style={{ marginTop: 16, background: "#00f08a", color: "#000", border: 0, borderRadius: 12, padding: "12px 20px", fontWeight: 800 }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
