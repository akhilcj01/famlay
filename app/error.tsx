"use client";

import Link from "next/link";
import { useEffect } from "react";
import { safeDigest } from "@/lib/error-ref";

/**
 * Segment error boundary (the in-app 500). Shows a generic line and the digest as a support ref, never
 * the error's message or stack; the server log has the details under the same digest.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const ref = safeDigest(error);
  useEffect(() => {
    // Dev: the full error for debugging. Production: the ref only.
    if (process.env.NODE_ENV !== "production") console.error(error);
    else console.error(`Callit error${ref ? ` ref ${ref}` : ""}`);
  }, [error, ref]);
  return (
    <div className="mx-auto max-w-[420px] px-4 pt-16 text-center" role="alert">
      <p className="num-xl text-ink-3">500</p>
      <h1 className="mt-3 title-lg">Something broke on our side</h1>
      <p className="mt-2 text-body text-ink-2">Your picks and ledger are safe. Try again in a sec.</p>
      {ref && <p className="num mt-3 text-micro text-ink-3">ref {ref}</p>}
      <div className="mt-6 flex justify-center gap-2">
        <button type="button" onClick={() => retry()} className="press h-[52px] rounded-[10px] bg-ink px-5 text-body font-semibold text-bg">
          Try again
        </button>
        <Link href="/" className="press flex h-[52px] items-center rounded-[10px] border border-line-strong px-5 text-body font-semibold text-ink-2 hover:text-ink">
          Home
        </Link>
      </div>
    </div>
  );
}
