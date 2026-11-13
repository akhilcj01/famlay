"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon, XIcon } from "@phosphor-icons/react";
import type { ModifierPillsProps } from "./types";

/** Conditions that move the odds. Neutral color; the arrow says which way it pushes whom. */
export function ModifierPills({ modifiers, onRemove }: ModifierPillsProps) {
  if (!modifiers.length) return null;
  return (
    <ul className="contents">
      {modifiers.map((m, i) => {
        const Glyph = m.kind === "advantage" ? ArrowUpRightIcon : ArrowDownRightIcon;
        return (
          <li key={`${m.text}-${i}`} className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface-2 pl-3 pr-3.5 text-[13px]">
            <Glyph size={14} className="text-ink-2" aria-hidden />
            <span className="text-ink">{m.text}</span>
            <span className="text-[12px] text-ink-3">
              {m.kind === "advantage" ? "helps" : "hurts"} {m.appliesTo}
            </span>
            {onRemove && (
              <button type="button" aria-label={`Remove ${m.text}`} onClick={() => onRemove(i)} className="press -mr-2 grid h-7 w-7 place-items-center rounded-full text-ink-3 hover:text-ink">
                <XIcon size={12} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
