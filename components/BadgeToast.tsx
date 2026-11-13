"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { markBadgesSeenAction } from "@/app/actions";
import { claimCelebration, winConfetti } from "./confetti";

export type NewBadge = { id: string; name: string; icon: string; desc: string };

/**
 * Unlock moment for badges earned since the user last looked. Marks exactly those badges seen on
 * the server, and also claims each (user, badge) locally, so a reload that races the "seen" write
 * (or a re-render after router.refresh) never replays the toast or confetti.
 */
export function BadgeToast({ badges, userId }: { badges: NewBadge[]; userId: string }) {
  const [queue, setQueue] = useState<NewBadge[]>([]);
  const shown = useRef(new Set<string>());
  useEffect(() => {
    const unseen = badges.filter((b) => !shown.current.has(b.id));
    if (!unseen.length) return;
    unseen.forEach((b) => shown.current.add(b.id));
    markBadgesSeenAction(unseen.map((b) => b.id)).catch(() => {});
    const fresh = unseen.filter((b) => claimCelebration(`badge:${userId}:${b.id}`));
    if (!fresh.length) return;
    setQueue((q) => [...q, ...fresh]);
    winConfetti();
  }, [badges, userId]);
  useEffect(() => {
    if (!queue.length) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 3600);
    return () => clearTimeout(t);
  }, [queue]);
  const b = queue[0];
  return (
    <AnimatePresence>
      {b && (
        <motion.div
          key={b.id}
          initial={{ y: -90, opacity: 0, scale: 0.9 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: -90, opacity: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 24 }}
          className="fixed inset-x-0 top-3 z-[80] mx-auto w-[min(92vw,380px)]"
          role="status"
        >
          <Link href="/badges" className="flex items-center gap-3 rounded-2xl border border-gold/50 bg-panel-2/95 px-4 py-3 shadow-[0_0_60px_-12px_#ffc940] backdrop-blur">
            <motion.span
              initial={{ rotate: -25, scale: 0.4 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 400, damping: 12, delay: 0.1 }}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-gold/15 text-2xl"
            >
              {b.icon}
            </motion.span>
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase tracking-[0.2em] text-gold">Badge unlocked</span>
              <span className="block truncate text-base font-black">{b.name}</span>
              <span className="block truncate text-[11px] text-mute">{b.desc}</span>
            </span>
          </Link>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
