"use client";

import { MicrophoneIcon, StopIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/util";
import type { CreateMicProps } from "./types";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * The create mic: a perfect circle (default 64px). Listening: stop glyph, a hairline ring scaled by
 * `level` (transform only, so reduced motion just holds it still), and the elapsed time underneath.
 */
export function CreateMicButton({ state, level = 0, seconds, onPress, size = 64 }: CreateMicProps) {
  const listening = state === "listening";
  const busy = state === "processing";
  const ring = listening ? 1 + Math.min(1, Math.max(0, level)) * 0.18 : 1;
  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={onPress}
        disabled={busy}
        aria-label={listening ? "Stop listening" : "Speak your bet"}
        aria-pressed={listening}
        aria-busy={busy || undefined}
        className="press relative grid shrink-0 place-items-center rounded-full disabled:opacity-60"
        style={{ width: size, height: size }}
      >
        <span
          aria-hidden
          className={cn("absolute inset-[-6px] rounded-full border transition-transform duration-[90ms] ease-[var(--ease-out)] motion-reduce:transition-none", listening ? "border-no/50" : "border-line")}
          style={{ transform: `scale(${ring})` }}
        />
        <span
          aria-hidden
          className={cn(
            "absolute inset-0 rounded-full transition-colors duration-[var(--dur-2)]",
            listening ? "bg-surface-3 shadow-[inset_0_0_0_1.5px_var(--color-no)]" : "bg-ink",
          )}
        />
        <span className={cn("relative", listening ? "text-ink" : "text-bg")}>
          {listening ? <StopIcon size={22} weight="fill" aria-hidden /> : busy ? <span className="live-dot block h-2 w-2 rounded-full bg-bg" /> : <MicrophoneIcon size={24} aria-hidden />}
        </span>
      </button>
      <span aria-live="polite" className="num h-4 text-[12px] leading-4 text-ink-3">
        {listening ? (seconds != null ? fmt(seconds) : "Listening") : busy ? "Getting the line" : ""}
      </span>
    </div>
  );
}
