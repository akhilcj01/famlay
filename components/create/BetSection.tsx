"use client";

import { motion, useReducedMotion } from "framer-motion";
import { DUR, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";
import { SkeletonPills } from "./Skeleton";
import type { BetSectionProps } from "./types";

/**
 * One row of the create card. Empty or filling with no content: shimmer pills. Filled: content
 * settles in (fade + 6px rise; none under reduced motion). `focused` rings the section a follow-up points at.
 */
export function BetSection({ label, status, focused, onEdit, children }: BetSectionProps) {
  const reduce = useReducedMotion();
  const has = status !== "empty" && children != null && children !== false;
  return (
    <section aria-label={label} aria-busy={status === "filling" || undefined} data-status={status} className={cn("relative py-4 first:pt-0 last:pb-0", focused && "before:absolute before:-inset-x-2 before:inset-y-1 before:rounded-[10px] before:border before:border-line-strong")}>
      <div className="relative mb-2.5 flex h-6 items-center justify-between">
        <h3 className="text-[12px] font-medium text-ink-3">{label}</h3>
        {onEdit && status === "filled" && (
          <button type="button" onClick={onEdit} className="press -mr-2 h-8 rounded-full px-3 text-[12px] text-ink-3 hover:text-ink">
            Edit
          </button>
        )}
      </div>
      {has ? (
        <motion.div
          className="relative"
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: DUR[3], ease: EASE_OUT }}
        >
          {children}
        </motion.div>
      ) : (
        <SkeletonPills />
      )}
    </section>
  );
}
