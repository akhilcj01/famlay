"use client";

import { AnimatedNumber } from "./AnimatedNumber";
import { formatStake } from "@/lib/stakes";
import { cn } from "@/lib/util";

/** Animated ledger number with sign coloring. */
export function StakeNumber({ amount, type, className, colored = true }: { amount: number; type: string; className?: string; colored?: boolean }) {
  return (
    <AnimatedNumber
      value={amount}
      format={(n) => formatStake(Math.abs(n) < 0.005 ? 0 : n, type, true)}
      className={cn("num", colored && (amount > 0.004 ? "text-yes" : amount < -0.004 ? "text-no" : "text-ink"), className)}
    />
  );
}
