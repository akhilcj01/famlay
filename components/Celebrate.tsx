"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { claimCelebration, winConfetti } from "./confetti";
import { StakeNumber } from "./StakeNumber";

/** Wins older than this never celebrate (e.g. opening an old bet on a new device). */
const FRESH_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Fires once per viewer per settlement when they won. Keyed by user + bet + settledAt, so a
 * reload or revisit stays quiet, but a reopened-and-resettled bet can celebrate again.
 */
export function Celebrate({
  betId,
  userId,
  settledAt,
  net,
  stakeType,
  won,
}: {
  betId: string;
  userId: string | null;
  settledAt: string | null;
  net: number;
  stakeType: string;
  won: boolean;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!won || !userId || !settledAt) return;
    if (Date.now() - new Date(settledAt).getTime() > FRESH_MS) return;
    if (!claimCelebration(`win:${userId}:${betId}:${settledAt}`)) return;
    setShow(true);
    winConfetti();
  }, [betId, userId, settledAt, won]);
  useEffect(() => {
    if (!show) return;
    const t = setTimeout(() => setShow(false), 3200);
    return () => clearTimeout(t);
  }, [show]);
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: -80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -80, opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 22 }}
          className="fixed inset-x-0 top-3 z-[70] mx-auto w-fit rounded-2xl border border-yes/50 bg-panel-2/95 px-5 py-3 text-center shadow-[0_0_60px_-10px_#00f08a] backdrop-blur"
        >
          <p className="text-xs font-bold uppercase tracking-widest text-yes">You called it</p>
          {net !== 0 && <StakeNumber amount={net} type={stakeType} className="text-2xl font-black" />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
