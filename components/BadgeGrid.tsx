"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { motion, useReducedMotion } from "framer-motion";
import { DUR, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";
import { BadgeIcon } from "./BadgeIcon";

export type BadgeView = { id: string; name: string; icon: string; desc: string; tier: string; unlockedAt: string | null; progress: [number, number] };

export function BadgeGrid({ badges }: { badges: BadgeView[] }) {
  const hydrated = useHydrated();
  const reduce = useReducedMotion();
  return (
    <ul className="grid grid-cols-3 gap-x-3 gap-y-7 sm:grid-cols-4">
      {badges.map((b, i) => {
        const on = !!b.unlockedAt;
        const [cur, target] = b.progress;
        return (
          <motion.li
            key={b.id}
            initial={hydrated && !reduce ? { opacity: 0, y: 8 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 8) * 0.03, duration: DUR[3], ease: EASE_OUT }}
            className="flex flex-col items-start"
            title={b.desc}
          >
            <BadgeIcon icon={b.icon} tier={b.tier} unlocked={on} />
            <span className={cn("mt-2.5 text-[13px] font-medium leading-tight", on ? "text-ink" : "text-ink-2")}>{b.name}</span>
            <span className="mt-1 line-clamp-2 text-[12px] leading-snug text-ink-3">{b.desc}</span>
            {!on && target > 1 && (
              <span className="mt-2 flex w-full items-center gap-1.5" aria-label={`${cur} of ${target}`}>
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-ink-2" style={{ width: `${Math.round((cur / target) * 100)}%` }} />
                </span>
                <span className="num text-[11px] text-ink-3">
                  {cur}/{target}
                </span>
              </span>
            )}
            {on && (
              <span className="num mt-1.5 text-[11px] text-ink-3">{new Date(b.unlockedAt!).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
            )}
            <span className="sr-only">{on ? "Unlocked" : "Locked"}</span>
          </motion.li>
        );
      })}
    </ul>
  );
}
