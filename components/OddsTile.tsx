"use client";

import { motion } from "framer-motion";
import { formatAmerican } from "@/lib/odds/american";
import { cn } from "@/lib/util";

export type Tone = "yes" | "no" | "draw";

export function toneFor(index: number, count: number, key?: string): Tone {
  if (key === "draw") return "draw";
  if (key === "under" || key === "no") return "no";
  if (key === "over" || key === "yes") return "yes";
  if (index === 0) return "yes";
  if (index === count - 1) return "no";
  return "draw";
}

const toneText: Record<Tone, string> = { yes: "text-yes", no: "text-no", draw: "text-draw" };
const toneBar: Record<Tone, string> = { yes: "bg-yes", no: "bg-no", draw: "bg-draw" };
const toneBg: Record<Tone, string> = { yes: "bg-yes-dim", no: "bg-no-dim", draw: "bg-white/5" };
const toneGlow: Record<Tone, string> = { yes: "glow-yes", no: "glow-no", draw: "glow-draw" };

export function OddsTile({
  label,
  odds,
  prob,
  tone,
  selected,
  locked,
  winner,
  count,
  disabled,
  onClick,
}: {
  label: string;
  odds: number;
  prob: number;
  tone: Tone;
  selected?: boolean;
  locked?: boolean;
  winner?: boolean | null;
  count?: number;
  disabled?: boolean;
  onClick?: () => void;
}) {
  const lit = selected || locked;
  return (
    <motion.button
      type="button"
      layout
      whileTap={disabled ? undefined : { scale: 0.96 }}
      onClick={disabled ? undefined : onClick}
      className={cn(
        "relative flex min-w-0 flex-1 flex-col items-start overflow-hidden rounded-xl border border-line p-3 text-left transition-colors",
        lit ? cn(toneBg[tone], toneGlow[tone]) : "bg-panel-2 hover:border-mute/40",
        winner === false && "opacity-40",
        disabled && !lit ? "cursor-default" : "cursor-pointer",
      )}
    >
      <span className="w-full truncate text-[12px] font-medium text-ink/85">{label}</span>
      <span className={cn("num mt-1 text-[22px] font-bold leading-none", toneText[tone])}>{formatAmerican(odds)}</span>
      <span className="mt-1.5 flex w-full items-center gap-2">
        <span className="num text-[11px] text-mute">{Math.round(prob * 100)}%</span>
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/5">
          <motion.span
            className={cn("block h-full rounded-full", toneBar[tone])}
            initial={{ width: 0 }}
            animate={{ width: `${Math.round(prob * 100)}%` }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          />
        </span>
      </span>
      {count ? <span className="num absolute right-2 top-2 text-[10px] text-mute">{count}👤</span> : null}
      {locked && (
        <motion.span
          initial={{ scale: 0, rotate: -30 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 18 }}
          className="absolute right-2 top-2 text-sm"
        >
          🔒
        </motion.span>
      )}
      {winner && (
        <span className="absolute right-2 top-2 rounded bg-yes px-1.5 text-[10px] font-black text-black">WIN</span>
      )}
    </motion.button>
  );
}
