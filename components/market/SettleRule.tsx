"use client";

import { InfoIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useId, useState } from "react";
import { SETTLE_RULE_DETAIL } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";

/** "Settles on: … Creator confirms." with an info toggle that expands the full rule. `prefix` is the price source, shown first. */
export function SettleRule({ text, prefix }: { text: string; prefix?: string | null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="text-[13px] leading-[1.45] text-ink-3">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id} className="flex min-h-6 w-full items-start gap-2 text-left hover:text-ink-2">
        <span className="min-w-0 flex-1">
          {prefix && (
            <>
              <span className="text-ink-2">{prefix}</span>
              <span aria-hidden> · </span>
            </>
          )}
          {text}
        </span>
        <InfoIcon size={16} className="mt-px shrink-0" aria-label={open ? "Hide the full rule" : "Show the full rule"} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.p id={id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: DUR[3], ease: EASE_OUT }} className="overflow-hidden pt-1.5">
            {SETTLE_RULE_DETAIL}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
