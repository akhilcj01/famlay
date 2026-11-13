"use client";

import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import { useEffect, useState } from "react";
import { minus } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import { IOU_DISCLAIMER, formatStake, isIouStake } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { claimCelebration, resultBurst } from "./confetti";

/** Wins older than this never celebrate (e.g. opening an old bet on a new device). */
const FRESH_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Your result on a settled bet (§4.5): "You called it" / "Tough one", the net in num-hero, and
 * your record on this bet. The count-up and one 24-particle burst play once per viewer per
 * settlement (localStorage seen flag); revisits and reduced motion get the static block.
 * It sits on the bare canvas in the page flow, never over the header.
 */
export function Celebrate({
  betId,
  userId,
  settledAt,
  net,
  stakeType,
  won,
  record,
  children,
}: {
  betId: string;
  userId: string | null;
  settledAt: string | null;
  net: number;
  stakeType: string;
  won: boolean;
  record: string;
  children?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const [play, setPlay] = useState(false);
  const mv = useMotionValue(net);
  const text = useTransform(mv, (v) => minus(formatStake(Math.abs(v) < 0.005 ? 0 : v, stakeType, true)));

  useEffect(() => {
    if (!userId || !settledAt) return;
    if (Date.now() - new Date(settledAt).getTime() > FRESH_MS) return;
    if (!claimCelebration(`win:${userId}:${betId}:${settledAt}`)) return;
    if (reduce) return;
    setPlay(true);
    mv.set(0);
    const c = animate(mv, net, { duration: DUR[5], ease: EASE_OUT });
    if (won) resultBurst();
    return () => {
      // Never leave the count-up stranded mid-way (an effect re-run stops it): land on the real number.
      c.stop();
      mv.set(net);
    };
  }, [betId, userId, settledAt, won, net, mv, reduce]);

  const headline = won ? "You called it" : net < -0.004 ? "Tough one" : "Push";
  return (
    <section aria-label="Your result">
      <p className="text-[13px] leading-5 text-ink-3">{headline}</p>
      <motion.p className={cn("num-hero mt-1", net > 0.004 ? "text-yes" : net < -0.004 ? "text-no" : "text-ink")} initial={false} animate={play ? { scale: [0.98, 1] } : undefined} transition={{ duration: DUR[3] }}>
        {text}
      </motion.p>
      <p className="mt-2 text-[13px] text-ink-2">
        <span className="num">{record}</span>
        {isIouStake(stakeType) && <span className="text-ink-3"> · {IOU_DISCLAIMER}</span>}
      </p>
      {children}
    </section>
  );
}
