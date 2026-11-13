"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as Error & { digest?: string }).digest ?? "") : "";
  return (
    <div className="pt-16 text-center">
      <p className="num text-6xl font-black text-gold">500</p>
      <h1 className="mt-2 text-xl font-black">Something broke on our side</h1>
      <p className="mt-1 text-sm text-mute">Your picks and ledger are safe. Try again in a sec.</p>
      {digest && <p className="num mt-2 text-[10px] text-mute">ref {digest}</p>}
      <div className="mt-6 flex justify-center gap-2">
        <button onClick={() => retry()} className="rounded-xl bg-yes px-5 py-3 text-sm font-bold text-black">
          Try again
        </button>
        <Link href="/" className="rounded-xl border border-line px-5 py-3 text-sm font-semibold">
          Home
        </Link>
      </div>
    </div>
  );
}
