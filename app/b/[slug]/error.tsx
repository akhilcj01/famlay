"use client";

import { useEffect } from "react";

export default function BetError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="pt-16">
      <h1 className="title-lg">Couldn&apos;t load this bet.</h1>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">Your picks are safe. Try again.</p>
      <button type="button" onClick={() => retry()} className="press mt-6 h-12 rounded-full bg-ink px-6 text-[15px] font-medium text-bg">
        Retry
      </button>
    </div>
  );
}
