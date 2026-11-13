"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CATEGORIES } from "@/lib/categories";
import type { Suggestion } from "@/lib/personalize";

/** Rules-based suggestions render instantly; when AI is on we swap in punchier titles (cached daily). */
export function SuggestedBets({ initial, ai }: { initial: Suggestion[]; ai: boolean }) {
  const [items, setItems] = useState(initial);
  const hydrated = useHydrated();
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
    <div className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1">
      {items.map((s, i) => (
        <motion.div key={s.id} initial={hydrated ? { opacity: 0, x: 16 } : false} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="snap-start">
          <Link
            href={`/new?q=${encodeURIComponent(s.prompt)}`}
            className="flex h-full w-56 flex-col rounded-2xl border border-line bg-panel p-3.5 transition hover:border-yes/50 active:scale-[0.98]"
          >
            <span className="text-xl">{CATEGORIES[s.category]?.icon ?? "✨"}</span>
            <span className="mt-2 line-clamp-2 text-sm font-bold leading-snug">{s.title}</span>
            <span className="mt-auto pt-2 text-[11px] text-mute">{s.reason}</span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}
