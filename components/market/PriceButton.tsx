"use client";

import { CheckIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { fmtOdds } from "@/lib/market-view";
import { SPRING_LOCK } from "@/lib/motion";
import { cn } from "@/lib/util";

/** The capsule a price sits in. Shared by PriceButton (rows) and the two-sided hero, where the whole side is the button. */
export function priceCapsule({ tone, selected, locked, quiet }: { tone: "yes" | "no" | "neutral"; selected?: boolean; locked?: boolean; quiet?: boolean }) {
  return cn(
    "num relative inline-flex h-9 min-w-[76px] shrink-0 items-center justify-center gap-1 rounded-full border px-3.5 text-[14px] font-medium leading-none transition-colors duration-[var(--dur-1)]",
    selected
      ? "border-ink bg-ink text-bg"
      : locked
        ? "border-ink bg-transparent text-ink"
        : quiet
          ? "border-line bg-transparent text-ink-2"
          : cn("border-line bg-surface-2", tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-ink"),
  );
}

/**
 * The price you tap: a 36px capsule on a 44px target, American odds. Neutral by default; yes/no
 * color only on binary yes/no and over/under markets. Selected = ink fill; locked = ink outline
 * with a check. A price change flashes the tint for 600ms (no flash under reduced motion).
 */
export function PriceButton({
  odds,
  tone,
  selected,
  locked,
  disabled,
  onClick,
  label,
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

  const idle = disabled && !selected && !locked;
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled || undefined}
      aria-pressed={selected || locked || false}
      aria-label={`${label} at ${fmtOdds(odds)}`}
      className={cn("press relative flex h-11 shrink-0 items-center rounded-full", idle ? "cursor-default" : "cursor-pointer")}
    >
      <span className={cn(priceCapsule({ tone, selected, locked, quiet: idle }), !idle && !selected && "hover:bg-surface-3", flash === "up" && "flash-yes", flash === "down" && "flash-no")}>
        <AnimatePresence initial={false}>
          {locked && (
            <motion.span key="stamp" initial={reduce ? { opacity: 0 } : { scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={reduce ? { duration: 0.18 } : SPRING_LOCK} className="-ml-1 grid place-items-center" aria-hidden>
              <CheckIcon size={13} />
            </motion.span>
          )}
        </AnimatePresence>
        {fmtOdds(odds)}
      </span>
    </button>
  );
}
