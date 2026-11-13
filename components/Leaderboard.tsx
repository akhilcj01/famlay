"use client";

import Link from "next/link";
import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import type { Record_ } from "@/lib/stats";
import { STAKES, type StakeType } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { StakeNumber } from "./StakeNumber";
import { StreakFlame } from "./StreakFlame";
import { Avatar } from "./ui";

export function Leaderboard({ rows, meId }: { rows: { user: { id: string; username: string; emoji: string }; rec: Record_ }[]; meId?: string }) {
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
            <span className={cn("num text-sm font-black", i === 0 ? "text-gold" : "text-mute")}>{i === 0 ? "👑" : i + 1}</span>
            <span className="flex min-w-0 items-center gap-2">
              <Avatar emoji={r.user.emoji} size="sm" />
              <span className="truncate text-sm font-semibold">{r.user.username}</span>
              <StreakFlame count={r.rec.streak.count} type={r.rec.streak.type} />
            </span>
            <span className="num text-right text-sm font-bold">
              {r.rec.wins}-{r.rec.losses}
            </span>
            <span className="num text-right text-sm text-mute">{r.rec.wins + r.rec.losses ? Math.round(r.rec.winPct * 100) : 0}%</span>
          </Link>
          {Object.keys(r.rec.net).length > 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3 pl-[36px] text-xs">
              {Object.entries(r.rec.net).map(([t, v]) => (
                <span key={t} className="flex items-center gap-1">
                  <span className="text-[10px]">{STAKES[t as StakeType]?.emoji}</span>
                  <StakeNumber amount={v ?? 0} type={t} className="font-semibold" />
                </span>
              ))}
            </div>
          )}
        </motion.div>
      ))}
    </div>
  );
}
