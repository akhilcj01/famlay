"use client";

import Link from "next/link";
import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import type { Standing } from "@/lib/stats";
import { cn } from "@/lib/util";
import { StreakFlame } from "./StreakFlame";
import { Avatar } from "./ui";

/**
 * Group standings: rank, player, W-L, win %, bragging-rights points. Never an amount (money, meals,
 * net) for anyone, the viewer's own row included: rows come from groupLeaderboard, which has none.
 */
export function Leaderboard({ rows, meId }: { rows: Standing[]; meId?: string }) {
  const hydrated = useHydrated();
  return (
    <div data-surface="leaderboard" className="overflow-hidden rounded-2xl border border-line bg-panel">
      <div className="grid grid-cols-[28px_1fr_56px_44px_48px] items-center gap-2 border-b border-line px-3.5 py-2 text-[10px] font-semibold uppercase tracking-widest text-mute">
        <span>#</span>
        <span>Player</span>
        <span className="text-right">W-L</span>
        <span className="text-right">Win%</span>
        <span className="text-right">Pts</span>
      </div>
      {rows.map((r, i) => (
        <motion.div
          key={r.user.id}
          initial={hydrated ? { opacity: 0, x: -10 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: i * 0.06 }}
          className={cn("border-b border-line/60 px-3.5 py-3 last:border-0", r.user.id === meId && "bg-yes/[0.04]")}
        >
          <Link href={`/u/${encodeURIComponent(r.user.username)}`} className="grid grid-cols-[28px_1fr_56px_44px_48px] items-center gap-2">
            <span className={cn("num text-sm font-black", i === 0 ? "text-gold" : "text-mute")}>{i === 0 ? "👑" : i + 1}</span>
            <span className="flex min-w-0 items-center gap-2">
              <Avatar emoji={r.user.emoji} size="sm" />
              <span className="truncate text-sm font-semibold">{r.user.username}</span>
              <StreakFlame count={r.streak.count} type={r.streak.type} />
            </span>
            <span className="num text-right text-sm font-bold">
              {r.wins}-{r.losses}
            </span>
            <span className="num text-right text-sm text-mute">{r.wins + r.losses ? Math.round(r.winPct * 100) : 0}%</span>
            <span className="num text-right text-sm text-mute">{r.points}</span>
          </Link>
        </motion.div>
      ))}
    </div>
  );
}
