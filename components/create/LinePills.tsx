"use client";

import { CheckIcon, PlusIcon, StackIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { DUR, EASE_OUT } from "@/lib/motion";
import type { LinePillsProps, VoiceLine } from "./types";

/** "O/U 21.5", "−2.5", "to 11": the number a line hangs on, or null. */
export function lineValueText(l: VoiceLine): string | null {
  if (l.line == null) return null;
  if (l.market_type === "over_under" || l.market_type === "prop") return `O/U ${l.line}`;
  if (l.market_type === "spread") return l.line > 0 ? `+${l.line}` : `−${Math.abs(l.line)}`;
  if (l.market_type === "first_to") return `to ${l.line}`;
  return String(l.line);
}

/** Toggleable line pills. Two or more selected shows "Parlay N legs". */
export function LinePills({ lines, selected, onToggle, onAdd }: LinePillsProps) {
  const reduce = useReducedMotion();
  const legs = selected.length;
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {lines.map((l, i) => {
          const v = lineValueText(l);
          const on = selected.includes(i);
          return (
            <button key={`${l.label}-${i}`} type="button" className="chip" aria-pressed={on} onClick={() => onToggle?.(i)} disabled={!onToggle}>
              {on && <CheckIcon size={13} aria-hidden />}
              <span>{l.label}</span>
              {v && <span className="num opacity-60">{v}</span>}
            </button>
          );
        })}
        {onAdd && (
          <button type="button" onClick={onAdd} className="chip border-dashed" aria-label="Add a line">
            <PlusIcon size={13} aria-hidden />
            Line
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {legs >= 2 && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: 4 }}
            transition={{ duration: DUR[2], ease: EASE_OUT }}
            className="mt-3"
          >
            <span role="status" className="num inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface-3 px-3 text-[12px] text-ink">
              <StackIcon size={13} aria-hidden />
              Parlay {legs} legs
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
