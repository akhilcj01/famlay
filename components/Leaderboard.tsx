"use client";

import Link from "next/link";
import { useHydrated } from "@/lib/use-hydrated";
import { motion, useReducedMotion } from "framer-motion";
import { DUR, EASE_OUT } from "@/lib/motion";
import type { Standing } from "@/lib/stats";
import { cn } from "@/lib/util";
import { Monogram } from "./market/Monogram";

const COLS = "grid grid-cols-[20px_minmax(0,1fr)_44px_40px_40px_34px] items-center gap-x-2.5 sm:grid-cols-[24px_minmax(0,1fr)_64px_56px_56px_48px] sm:gap-x-4";

/**
 * Group standings as a league table, straight on the canvas: the leader's record once as the hero
 * numeral over the split bar, then hairline rows of rank, player, W-L, win %, points and streak.
 * Rank 1 is the only gold numeral. Your own row reads in ink, everyone else in ink-2; no tinted
 * row. Never an amount (money, meals, net) for anyone, the viewer's own row included: rows come
 * from groupLeaderboard, which has none.
 */
export function Leaderboard({ rows, meId }: { rows: Standing[]; meId?: string }) {
  const hydrated = useHydrated();
  const reduce = useReducedMotion();
  const top = rows[0];
  const decided = top ? top.wins + top.losses : 0;
  const topPct = decided ? Math.round(top.winPct * 100) : null;
  return (
    <div data-surface="leaderboard">
      {top && decided > 0 && (
        <div className="pb-5">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[13px] text-ink-2">
                <Monogram id={top.user.id} name={top.user.username} size={20} />
                <span className="truncate">{top.user.id === meId ? "You lead" : `${top.user.username} leads`}</span>
              </p>
              <p className="num-hero mt-2 flex items-baseline gap-1.5 text-ink">
                {top.wins}
                <span className="text-ink-3">–</span>
                {top.losses}
              </p>
            </div>
            <p className="pb-1 text-right text-[13px] text-ink-3">
              <span className="num-lg block text-ink-2">{topPct}%</span>
              <span className="mt-1 block">of bets won</span>
            </p>
          </div>
          <span className="mt-4 flex h-2 gap-[3px]" aria-hidden>
            <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${Math.min(97, Math.max(3, topPct ?? 0))}%` }} />
            <span className="h-full flex-1 rounded-full bg-surface-3" />
          </span>
        </div>
      )}

      <div className={cn(COLS, "border-b border-line pb-2 text-[12px] text-ink-3")}>
        <span aria-hidden />
        <span>Player</span>
        <span className="text-right">W-L</span>
        <span className="text-right">Win %</span>
        <span className="text-right">Pts</span>
        <span className="text-right">Strk</span>
      </div>
      {rows.map((r, i) => {
        const me = r.user.id === meId;
        const games = r.wins + r.losses;
        const streak = r.streak.type && r.streak.count >= 2 ? r.streak : null;
        return (
          <motion.div
            key={r.user.id}
            initial={hydrated && !reduce ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 8) * 0.04, duration: DUR[3], ease: EASE_OUT }}
            className="border-b border-line"
          >
            <Link href={`/u/${encodeURIComponent(r.user.username)}`} className={cn(COLS, "press min-h-[52px] py-2.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-1")}>
              {/* Rank 1 is a gold numeral, not a crown (§2.4). */}
              <span className={cn("num-md", i === 0 && r.wins + r.losses > 0 ? "text-gold" : "text-ink-3")} aria-label={`Rank ${i + 1}`}>
                {i + 1}
              </span>
              <span className="flex min-w-0 items-center gap-2.5">
                <Monogram id={r.user.id} name={r.user.username} size={24} />
                <span className={cn("truncate text-[15px]", me ? "font-medium text-ink" : "text-ink-2")}>{r.user.username}</span>
                {me && <span className="shrink-0 text-[12px] text-ink-3">you</span>}
              </span>
              <span className={cn("num-md text-right", me || i === 0 ? "text-ink" : "text-ink-2")}>
                {r.wins}-{r.losses}
              </span>
              <span className="num text-right text-[13px] text-ink-2">{games ? Math.round(r.winPct * 100) : 0}%</span>
              <span className="num text-right text-[13px] text-ink-2">{r.points}</span>
              {streak ? (
                <span className={cn("num text-right text-[13px]", streak.type === "W" ? "text-gold" : "text-no")} aria-label={`${streak.count} ${streak.type === "W" ? "wins" : "losses"} in a row`}>
                  {streak.type}-{streak.count}
                </span>
              ) : (
                <span className="text-right text-[13px] text-ink-3" aria-hidden>
                  –
                </span>
              )}
            </Link>
          </motion.div>
        );
      })}
    </div>
  );
}
