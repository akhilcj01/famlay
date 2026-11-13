"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useEffect, useState } from "react";
import { stripEmoji } from "@/lib/ledger-view";
import { categoryText } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import type { Suggestion } from "@/lib/personalize";

/** Rules-based suggestions render instantly; when AI is on we swap in punchier titles (cached daily). */
export function SuggestedBets({ initial, ai }: { initial: Suggestion[]; ai: boolean }) {
  const [items, setItems] = useState(initial);
  const hydrated = useHydrated();
  const reduce = useReducedMotion();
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
    <div className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-2 lg:overflow-visible lg:px-0">
      {items.map((s, i) => (
        <motion.div
          key={s.id}
          initial={hydrated && !reduce ? { opacity: 0, y: 6 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR[3], ease: EASE_OUT, delay: i * 0.04 }}
          className="snap-start"
        >
          <Link
            href={`/new?q=${encodeURIComponent(s.prompt)}`}
            className="press raised flex h-full min-h-[120px] w-60 flex-col rounded-[14px] border border-line bg-surface-1 p-4 transition-colors hover:border-line-strong hover:bg-surface-2 lg:w-auto"
          >
            {/* Category as a text chip (§2.4): no pictograms. */}
            <span className="self-start rounded-[6px] bg-surface-2 px-2 py-1 text-micro text-ink-2">{categoryText(s.category)}</span>
            <span className="mt-2.5 line-clamp-2 text-[15px] font-semibold leading-snug">{stripEmoji(s.title)}</span>
            <span className="mt-auto pt-2 text-label text-ink-3">{stripEmoji(s.reason)}</span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}
