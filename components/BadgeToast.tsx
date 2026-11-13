"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { markBadgesSeenAction } from "@/app/actions";
import type { Tier } from "@/lib/badges";
import { BadgeIcon } from "./BadgeIcon";
import { claimCelebration } from "./confetti";

export type NewBadge = { id: string; name: string; icon: string; tier: Tier; desc: string };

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
    // Confetti is for wins only (PRD R17). A badge gets the toast and nothing else.
    setQueue((q) => [...q, ...fresh]);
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
          initial={{ y: -24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -16, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.23, 1, 0.32, 1] }}
          className="fixed inset-x-0 top-3 z-[80] mx-auto w-[min(92vw,380px)]"
          role="status"
        >
          <Link href="/badges" className="raised flex items-center gap-3 rounded-[14px] border border-gold/40 bg-surface-1/95 px-4 py-3 backdrop-blur">
            <motion.span
              initial={{ rotate: -25, scale: 0.4 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 400, damping: 12, delay: 0.1 }}
              className="shrink-0"
            >
              <BadgeIcon icon={b.icon} tier={b.tier} unlocked />
            </motion.span>
            <span className="min-w-0">
              <span className="block text-micro font-medium text-gold">Badge unlocked</span>
              <span className="block truncate text-[17px] font-medium leading-6 text-ink">{b.name}</span>
              <span className="block truncate text-label text-ink-2">{b.desc}</span>
            </span>
          </Link>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
