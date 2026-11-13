"use client";

import { PlusIcon, XIcon } from "@phosphor-icons/react";
import { Monogram } from "@/components/market/Monogram";
import type { SidesPillsProps } from "./types";

/** Sides as pills: member monograms + label, the team (club) quiet after a hairline. "vs" between. */
export function SidesPills({ sides, teams, editable, onAdd, onRemove }: SidesPillsProps) {
  const teamOf = (label: string, members?: string[]) => teams?.find((t) => t.side === label || members?.includes(t.side))?.label;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {sides.map((s, i) => {
        const people = s.members?.length ? s.members : [s.label];
        const team = teamOf(s.label, s.members);
        return (
          <div key={s.label} className="contents">
            {i > 0 && <span className="px-0.5 text-[12px] text-ink-3">vs</span>}
            <span className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface-2 pl-1.5 pr-3.5 text-[13px] text-ink">
              <span className="flex -space-x-1.5">
                {people.slice(0, 3).map((p) => (
                  <Monogram key={p} id={p} name={p} size={24} className="ring-2 ring-surface-2" />
                ))}
              </span>
              <span>{s.label}</span>
              {team && <span className="border-l border-line pl-2 text-ink-2">{team}</span>}
              {editable && onRemove && (
                <button type="button" aria-label={`Remove ${s.label}`} onClick={() => onRemove(s.label)} className="press -mr-2 grid h-7 w-7 place-items-center rounded-full text-ink-3 hover:text-ink">
                  <XIcon size={12} />
                </button>
              )}
            </span>
          </div>
        );
      })}
      {editable && onAdd && (
        <button type="button" aria-label="Add a side" onClick={onAdd} className="press grid h-9 w-9 place-items-center rounded-full border border-dashed border-line-strong text-ink-2 hover:text-ink">
          <PlusIcon size={14} />
        </button>
      )}
    </div>
  );
}
