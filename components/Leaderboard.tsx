"use client";

import Link from "next/link";
import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import type { Record_ } from "@/lib/stats";
import { cn } from "@/lib/util";
import { Monogram } from "./market/Monogram";
import { StakeNumber } from "./StakeNumber";
import { Streak } from "./Streak";

export function Leaderboard({ rows, meId }: { rows: { user: { id: string; username: string }; rec: Record_ }[]; meId?: string }) {
  const hydrated = useHydrated();
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="grid grid-cols-[28px_1fr_56px_48px] items-center gap-2 border-b border-line px-3.5 py-2 text-[10px] font-semibold uppercase tracking-widest text-mute">
        <span>#</span>
        <span>Player</span>
        <span className="text-right">W-L</span>
        <span className="text-right">Win%</span>
      </div>
      {rows.map((r, i) => (
        <motion.div
          key={r.user.id}
          initial={hydrated ? { opacity: 0, x: -10 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: i * 0.06 }}
          className={cn("border-b border-line/60 px-3.5 py-3 last:border-0", r.user.id === meId && "bg-yes/[0.04]")}
        >
          <Link href={`/u/${encodeURIComponent(r.user.username)}`} className="grid grid-cols-[28px_1fr_56px_48px] items-center gap-2">
            {/* Rank 1 is a gold numeral, not a crown (§2.4). */}
            <span className={cn("num-sm font-semibold", i === 0 ? "text-gold" : "text-ink-3")} aria-label={`Rank ${i + 1}`}>
              {i + 1}
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <Monogram id={r.user.id} name={r.user.username} size={24} />
              <span className="truncate text-sm font-semibold">{r.user.username}</span>
              <Streak count={r.rec.streak.count} type={r.rec.streak.type} />
            </span>
            <span className="num text-right text-sm font-bold">
              {r.rec.wins}-{r.rec.losses}
            </span>
            <span className="num text-right text-sm text-mute">{r.rec.wins + r.rec.losses ? Math.round(r.rec.winPct * 100) : 0}%</span>
          </Link>
          {Object.keys(r.rec.net).length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3 pl-[36px] text-xs">
              {Object.entries(r.rec.net).map(([t, v]) => (
                <StakeNumber key={t} amount={v ?? 0} type={t} className="font-semibold" />
              ))}
            </div>
          )}
        </motion.div>
      ))}
    </div>
  );
}
