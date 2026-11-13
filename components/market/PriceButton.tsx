"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { fmtOdds } from "@/lib/market-view";
import { SPRING_LOCK } from "@/lib/motion";
import { cn } from "@/lib/util";

/**
 * The price you tap (§4.2): min 96x44, American odds in num-md. Neutral by default; yes/no tint
 * only on binary yes/no and over/under markets. Selected = ink outline on surface-3; locked = an
 * ink check stamp. A price change flashes the tint for 600ms (no flash under reduced motion).
 */
export function PriceButton({
  odds,
  tone,
  selected,
  locked,
  disabled,
  onClick,
  label,
  size = "md",
}: {
  odds: number;
  tone: "yes" | "no" | "neutral";
  selected?: boolean;
  locked?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  label: string;
  size?: "md" | "sm";
}) {
  const reduce = useReducedMotion();
  const prev = useRef(odds);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (odds === prev.current) return;
    // Shorter odds (lower payout) = probability up.
    setFlash(odds < prev.current ? "up" : "down");
    prev.current = odds;
    const t = setTimeout(() => setFlash(null), 650);
    return () => clearTimeout(t);
  }, [odds]);

  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      aria-pressed={selected || locked || false}
      aria-label={`${label} at ${fmtOdds(odds)}`}
      className={cn(
        "press relative flex shrink-0 items-center justify-center rounded-[10px] px-3",
        size === "md" ? "h-11 min-w-24" : "h-9 min-w-20",
        tone === "yes" ? "bg-yes-tint text-yes" : tone === "no" ? "bg-no-tint text-no" : "bg-surface-2 text-ink",
        selected && "bg-surface-3 text-ink shadow-[inset_0_0_0_1.5px_var(--color-ink)]",
        locked && "bg-surface-3 text-ink shadow-[inset_0_0_0_1.5px_var(--color-ink)]",
        disabled && !selected && !locked ? "cursor-default" : "cursor-pointer hover:brightness-110",
        flash === "up" && "flash-yes",
        flash === "down" && "flash-no",
      )}
    >
      <span className={cn(size === "md" ? "num-md" : "num text-[15px] font-semibold")}>{fmtOdds(odds)}</span>
      <AnimatePresence initial={false}>
        {locked && (
          <motion.span
            key="stamp"
            initial={reduce ? { opacity: 0 } : { scale: 1.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={reduce ? { duration: 0.18 } : SPRING_LOCK}
            className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-ink text-bg"
            aria-hidden
          >
            <CheckIcon size={12} weight="bold" />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
