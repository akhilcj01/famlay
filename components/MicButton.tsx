"use client";

import { MicrophoneIcon, StopIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/util";

/**
 * The composer's mic (DIRECTION §3.3). A 44px target that always holds its slot: without browser
 * speech-to-text it's invisible and inert, so the field never jumps and typing still works.
 * Listening: the icon becomes Stop with a 1.5px --no ring, so stop is always visible. Nothing loops.
 */
export function MicButton({ supported, listening, onToggle, className }: { supported: boolean; listening: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={!supported}
      aria-hidden={!supported || undefined}
      tabIndex={supported ? undefined : -1}
      aria-label="Speak your line"
      aria-pressed={listening}
      className={cn(
        "press grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink transition-[box-shadow,background-color] duration-[var(--dur-2)]",
        listening ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-no)]" : "hover:bg-surface-3",
        !supported && "invisible",
        className,
      )}
    >
      {listening ? <StopIcon size={18} weight="fill" aria-hidden /> : <MicrophoneIcon size={20} aria-hidden />}
    </button>
  );
}
