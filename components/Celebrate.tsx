"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { winConfetti } from "./confetti";
import { StakeNumber } from "./StakeNumber";

/** Fires confetti once per bet when the viewer won. */
export function Celebrate({ betId, net, stakeType, won }: { betId: string; net: number; stakeType: string; won: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!won) return;
    const k = `celebrated:${betId}`;
    if (localStorage.getItem(k)) return;
    localStorage.setItem(k, "1");
    setShow(true);
    winConfetti();
    const t = setTimeout(() => setShow(false), 3200);
    return () => clearTimeout(t);
  }, [betId, won]);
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
          <p className="text-xs font-bold uppercase tracking-widest text-yes">You called it 🎉</p>
          {net !== 0 && <StakeNumber amount={net} type={stakeType} className="text-2xl font-black" />}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
