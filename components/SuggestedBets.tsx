"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { stripEmoji } from "@/lib/ledger-view";
import type { Suggestion } from "@/lib/personalize";

/**
 * Suggestions as one row of chips under the composer. Rules-based ones render instantly; when AI is
 * on we swap in punchier titles (cached daily). Scrolls sideways on phones, wraps on desktop.
 */
export function SuggestedBets({ initial, ai }: { initial: Suggestion[]; ai: boolean }) {
  const [items, setItems] = useState(initial);
  useEffect(() => {
    setItems(initial);
    if (!ai) return;
    let live = true;
    fetch("/api/suggestions")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { suggestions?: Suggestion[] } | null) => {
        if (live && d?.suggestions?.length) setItems(d.suggestions);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [initial, ai]);
  return (
    <ul className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
      {items.map((s) => (
        <li key={s.id} className="shrink-0">
          <Link href={`/new?q=${encodeURIComponent(s.prompt)}`} className="chip" title={stripEmoji(s.reason)}>
            {stripEmoji(s.title)}
          </Link>
        </li>
      ))}
    </ul>
  );
}
