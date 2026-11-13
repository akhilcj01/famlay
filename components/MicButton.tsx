"use client";

import { MicrophoneIcon, StopIcon } from "@phosphor-icons/react";
import { useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { TRACE_BARS, fmtElapsed } from "@/lib/mic-level";
import { useMicLevel } from "@/lib/use-mic-level";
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

/**
 * Listening strip (§4.13): a 7-bar level trace and a "0:04" timer, shown inside the composer field
 * only while capture runs. The trace follows the real mic level when the browser gives us one
 * (lib/use-mic-level.ts), else a slow synthetic breath; under reduced motion it's a static arch.
 * Mount it only while listening: unmounting stops the audio tracks and closes the AudioContext.
 */
export function ListeningStrip({ className }: { className?: string }) {
  const reduce = !!useReducedMotion();
  const bars = useRef<(HTMLElement | null)[]>([]);
  const source = useMicLevel(true, bars, reduce);
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(started);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  return (
    <span role="status" data-listening-strip data-level-source={source} className={cn("pointer-events-none inline-flex h-5 shrink-0 items-center gap-2", className)}>
      <span className="sr-only">Listening</span>
      <span aria-hidden className="flex h-3.5 items-center gap-[3px]">
        {Array.from({ length: TRACE_BARS }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              bars.current[i] = el;
            }}
            className="block h-full w-[2px] origin-center rounded-full bg-ink transition-transform duration-[90ms] ease-[var(--ease-out)] will-change-transform motion-reduce:transition-none"
            style={{ transform: "scaleY(0.3)" }}
          />
        ))}
      </span>
      <span aria-hidden className="num-mono text-[12px] leading-none text-ink-2">
        {fmtElapsed(now - started)}
      </span>
    </span>
  );
}
