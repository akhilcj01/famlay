"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import { cn } from "@/lib/util";

export type BadgeView = { id: string; name: string; icon: string; desc: string; tier: string; unlockedAt: string | null; progress: [number, number] };

const tierRing: Record<string, string> = { bronze: "ring-[#c98a5a]/50", silver: "ring-[#c9d1dc]/50", gold: "ring-gold/60" };

export function BadgeGrid({ badges }: { badges: BadgeView[] }) {
  const hydrated = useHydrated();
  return (
    <div className="grid grid-cols-3 gap-2">
      {badges.map((b, i) => {
        const on = !!b.unlockedAt;
        const [cur, target] = b.progress;
        return (
          <motion.div
            key={b.id}
            initial={hydrated ? { opacity: 0, y: 10 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.03 }}
            className={cn("flex flex-col items-center rounded-2xl border border-line bg-panel p-3 text-center", !on && "opacity-55")}
            title={b.desc}
          >
            <motion.span
              whileHover={on ? { rotate: [0, -8, 8, 0], scale: 1.08 } : undefined}
              className={cn("grid h-12 w-12 place-items-center rounded-full bg-panel-2 text-2xl ring-2", on ? tierRing[b.tier] : "ring-line grayscale")}
            >
              {on ? b.icon : "🔒"}
            </motion.span>
            <span className="mt-2 text-[12px] font-bold leading-tight">{b.name}</span>
            <span className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-mute">{b.desc}</span>
            {!on && target > 1 && (
              <span className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/5">
                <span className="block h-full rounded-full bg-gold" style={{ width: `${Math.round((cur / target) * 100)}%` }} />
              </span>
            )}
            {on && <span className="mt-1 text-[10px] font-semibold text-gold">{new Date(b.unlockedAt!).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>}
          </motion.div>
        );
      })}
    </div>
  );
}
