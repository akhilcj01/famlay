"use client";

import { cn } from "@/lib/util";
import { PILL_ICONS } from "./icons";
import type { CategoryPillsProps } from "./types";

/** Bet types as small pills: one scrolling row on phones, wraps on desktop. */
export function CategoryPills({ pills, selected, onSelect, className }: CategoryPillsProps & { className?: string }) {
  return (
    <div role="group" aria-label="Bet type" className={cn("no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0", className)}>
      {pills.map((p) => {
        const Glyph = PILL_ICONS[p.id];
        return (
          <button key={p.id} type="button" className="chip shrink-0" aria-pressed={selected === p.id} onClick={() => onSelect?.(p.id)}>
            <Glyph size={16} aria-hidden />
            {p.label}
          </button>
        );
      })}
    </div>
  );
}
