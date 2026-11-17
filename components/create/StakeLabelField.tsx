"use client";

import { STAKE_LABEL_MAX, STAKE_LABEL_MIN, cleanStakeLabel } from "@/lib/stakes";
import { cn } from "@/lib/util";

/** True when the text would be accepted as a custom stake (2 to 60 characters once cleaned). */
export const stakeLabelOk = (s: string) => cleanStakeLabel(s) != null;

/**
 * The one text field behind "Something else": what the loser owes, in the creator's words.
 * Single line, 60 characters. The count appears only near the limit; the hint only once the
 * field has been typed in and is still too short.
 */
export function StakeLabelField({ value, onChange, id = "stake-label", className }: { value: string; onChange: (v: string) => void; id?: string; className?: string }) {
  const n = [...value.trim()].length;
  const short = n > 0 && n < STAKE_LABEL_MIN;
  return (
    <div className={className}>
      <label htmlFor={id} className="sr-only">
        What you are playing for
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
        maxLength={STAKE_LABEL_MAX}
        placeholder="Loser washes the car"
        autoComplete="off"
        enterKeyHint="done"
        aria-describedby={`${id}-hint`}
        className="block h-12 w-full min-w-0 appearance-none rounded-[10px] border border-line bg-surface-2 px-3.5 text-[16px] text-ink outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong focus:bg-surface-3"
      />
      <p id={`${id}-hint`} className="mt-2 flex items-baseline justify-between gap-3 text-[12px] leading-[1.5] text-ink-3">
        <span>{short ? "A couple more letters." : "Owed once, whatever the odds."}</span>
        <span className={cn("num shrink-0", n < STAKE_LABEL_MAX - 15 && "invisible")} aria-hidden={n < STAKE_LABEL_MAX - 15}>
          {n}/{STAKE_LABEL_MAX}
        </span>
      </p>
    </div>
  );
}
