"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useHydrated } from "@/lib/use-hydrated";
import { useEffect, useRef, useState } from "react";
import { formatAmerican } from "@/lib/odds/american";
import { cn } from "@/lib/util";
import { Sparkline } from "./Sparkline";

export type Tone = "yes" | "no" | "draw";

export function toneFor(index: number, count: number, key?: string): Tone {
  if (key === "draw") return "draw";
  if (key === "under" || key === "no") return "no";
  if (key === "over" || key === "yes") return "yes";
  if (count > 3) return index === 0 ? "yes" : "draw";
  if (index === 0) return "yes";
  if (index === count - 1) return "no";
  return "draw";
}

export const toneHex: Record<Tone, string> = { yes: "#00f08a", no: "#ff3d63", draw: "#b9c1cf" };
const toneText: Record<Tone, string> = { yes: "text-yes", no: "text-no", draw: "text-draw" };
const toneBar: Record<Tone, string> = { yes: "bg-yes", no: "bg-no", draw: "bg-draw" };
const toneBg: Record<Tone, string> = { yes: "bg-yes-dim", no: "bg-no-dim", draw: "bg-white/5" };
const toneGlow: Record<Tone, string> = { yes: "glow-yes", no: "glow-no", draw: "glow-draw" };

/** Remembers the previous odds so a move can flash ▲/▼. */
function useMove(odds: number) {
  const prev = useRef(odds);
  const [move, setMove] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (odds === prev.current) return;
    // Shorter odds (lower payout) = probability up.
    setMove(odds < prev.current ? "up" : "down");
    prev.current = odds;
    const t = setTimeout(() => setMove(null), 2200);
    return () => clearTimeout(t);
  }, [odds]);
  return move;
}

export function OddsTile({
  label,
  odds,
  prob,
  tone,
  history,
  selected,
  locked,
  winner,
  disabled,
  onClick,
  children,
}: {
  label: string;
  odds: number;
  prob: number;
  tone: Tone;
  history?: number[];
  selected?: boolean;
  locked?: boolean;
  winner?: boolean | null;
  disabled?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const lit = selected || locked;
  const move = useMove(odds);
  const hydrated = useHydrated();
  return (
    <motion.button
      type="button"
      layout
      whileTap={disabled ? undefined : { scale: 0.96 }}
      onClick={disabled ? undefined : onClick}
      aria-pressed={lit}
      aria-label={`${label} ${formatAmerican(odds)}, ${Math.round(prob * 100)} percent`}
      className={cn(
        "relative flex min-w-0 flex-1 flex-col items-start overflow-hidden rounded-xl border border-line p-3 text-left transition-colors",
        lit ? cn(toneBg[tone], toneGlow[tone]) : "bg-panel-2 hover:border-mute/40",
        winner === false && "opacity-40",
        disabled && !lit ? "cursor-default" : "cursor-pointer",
      )}
    >
      <span className="w-full truncate pr-5 text-[12px] font-medium text-ink/85">{label}</span>
      <span className="mt-1 flex items-baseline gap-1.5">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={odds}
            initial={{ y: move === "up" ? 10 : -10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: move === "up" ? -10 : 10, opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 30 }}
            className={cn("num text-[22px] font-bold leading-none", toneText[tone])}
          >
            {formatAmerican(odds)}
          </motion.span>
        </AnimatePresence>
        <AnimatePresence>
          {move && (
            <motion.span
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              className={cn("num text-[10px] font-bold", move === "up" ? "text-yes" : "text-no")}
            >
              {move === "up" ? "▲" : "▼"}
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <span className="mt-1.5 flex w-full items-center gap-2">
        <span className="num text-[11px] text-mute">{Math.round(prob * 100)}%</span>
        <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/5">
          <motion.span
            className={cn("block h-full rounded-full", toneBar[tone])}
            initial={false}
            animate={{ width: `${Math.round(prob * 100)}%` }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          />
        </span>
      </span>
      {history && history.length > 1 && <Sparkline values={history} color={toneHex[tone]} className="mt-1.5 w-full opacity-80" height={16} />}
      {children}
      {locked && (
        <motion.span
          initial={hydrated ? { scale: 0, rotate: -30 } : false}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: "spring", stiffness: 500, damping: 18 }}
          className="absolute right-2 top-2 text-sm"
        >
          🔒
        </motion.span>
      )}
      {winner && <span className="absolute right-2 top-2 rounded bg-yes px-1.5 text-[10px] font-black text-black">WIN</span>}
    </motion.button>
  );
}
