"use client";

import { safeDigest } from "@/lib/error-ref";

/**
 * Last-resort boundary (the root layout failed). Renders its own document with inline styles (no
 * globals.css here), using the app's tokens. Generic copy and the digest as a ref only: never the
 * error's message or stack.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const ref = safeDigest(error);
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#0a0b0d", color: "#f2f4f7", fontFamily: "ui-sans-serif, -apple-system, system-ui, sans-serif", textAlign: "center", padding: 16 }}>
        <title>Something went wrong · Famlay</title>
        <main role="alert">
          <p style={{ fontSize: 40, fontWeight: 700, color: "#6b727d", margin: 0, fontVariantNumeric: "tabular-nums" }}>500</p>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: "12px 0 8px" }}>Famlay hit a snag</h1>
          <p style={{ color: "#a9b0ba", fontSize: 15, margin: 0 }}>Your data is safe. Try again in a sec.</p>
          {ref && <p style={{ color: "#6b727d", fontSize: 11, marginTop: 12, fontVariantNumeric: "tabular-nums" }}>ref {ref}</p>}
          <button type="button" onClick={() => retry()} style={{ marginTop: 20, height: 52, background: "#f2f4f7", color: "#0a0b0d", border: 0, borderRadius: 10, padding: "0 20px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
