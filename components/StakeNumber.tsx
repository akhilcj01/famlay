"use client";

import { AnimatedNumber } from "./AnimatedNumber";
import { formatStake } from "@/lib/stakes";
import { cn } from "@/lib/util";

/** Animated ledger number with sign coloring. */
export function StakeNumber({ amount, type, className, colored = true, duration }: { amount: number; type: string; className?: string; colored?: boolean; duration?: number }) {
  return (
    <AnimatedNumber
      value={amount}
      duration={duration}
      // Whole units stay whole while the number rolls (meals never read "0.73 meals").
      format={(n) => formatStake(Math.abs(n) < 0.005 ? 0 : type === "MEALS" ? Math.round(n) : n, type, true)}
      className={cn("num", colored && (amount > 0.004 ? "text-yes" : amount < -0.004 ? "text-no" : "text-ink"), className)}
    />
  );
}
