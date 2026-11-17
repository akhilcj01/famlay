"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/util";
import type { ChanceSliderProps, ChanceSource, VoiceSide } from "./types";

export const CHANCE_SOURCE_LABEL: Record<ChanceSource, string> = {
  laplace: "From your record",
  "laplace+modifier": "Record, adjusted",
  user_set: "You set this",
  even: "Even",
  ai: "Famlay AI",
  live: "Real game",
};

/** Display-only fair American odds for a 0-100 chance (the parent may pass real odds instead). */
export function fairAmerican(pct: number): string {
  const p = Math.min(99, Math.max(1, pct)) / 100;
  if (p === 0.5) return "+100";
  return p > 0.5 ? `−${Math.round((p / (1 - p)) * 100)}` : `+${Math.round(((1 - p) / p) * 100)}`;
}

const clampPct = (n: number) => Math.min(99, Math.max(1, Math.round(n)));
const isSide = (s: VoiceSide, who: string | null) => !!who && (s.label === who || !!s.members?.includes(who));

/**
 * Two-sided chance slider: "AJ 65%" left, "TJ 35%" right, a two-tone track between. `chance` is the
 * 0-1 probability of `chanceOn`; the slider shows sides[0] on the left either way. Drag anywhere on
 * the track, arrows (1), Page keys (10), Home/End. 3+ sides render a read-only split bar.
 */
export function ChanceSlider({ sides, chance, chanceOn, chanceSource, reasoning, onChange, odds, disabled, shares }: ChanceSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const interactive = !disabled && !!onChange && sides.length === 2;
  const onRight = sides.length === 2 && isSide(sides[1], chanceOn);
  const leftPct = clampPct(((chance ?? 0.5) * 100 * (onRight ? -1 : 1)) + (onRight ? 100 : 0));

  const footer = (
    <p className="mt-1 text-[13px] leading-[1.5] text-ink-3">
      <span className="text-ink-2">{CHANCE_SOURCE_LABEL[chanceSource]}.</span>
      {reasoning ? ` ${reasoning}` : ""}
    </p>
  );

  if (sides.length !== 2) {
    const even = Math.round(100 / Math.max(1, sides.length));
    // Three or more sides: each one's own share when the line has been priced, an even split until then.
    const pct = (i: number) => (shares && shares.length === sides.length && Number.isFinite(shares[i]) ? Math.round(shares[i] * 100) : even);
    const top = Math.max(...sides.map((_, i) => pct(i)));
    return (
      <div>
        <div className="flex h-1.5 gap-1">
          {sides.map((s, i) => (
            <span key={s.label} className={cn("h-full rounded-full", pct(i) === top ? "bg-ink" : "bg-line-strong")} style={{ width: `${Math.max(3, pct(i))}%` }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-ink-2">
          {sides.map((s, i) => (
            <span key={s.label} className={cn("num", pct(i) === top && "text-ink")}>
              {s.label} {pct(i)}%
            </span>
          ))}
        </div>
        {footer}
      </div>
    );
  }

  const [a, b] = sides;
  const set = (pctLeft: number) => {
    const v = clampPct(pctLeft);
    if (!interactive || v === leftPct) return;
    onChange?.((onRight ? 100 - v : v) / 100);
  };
  const fromPointer = (e: PointerEvent) => {
    const r = track.current?.getBoundingClientRect();
    if (r) set(((e.clientX - r.left) / r.width) * 100);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (step) set(leftPct + step);
    else if (e.key === "Home") set(1);
    else if (e.key === "End") set(99);
    else return;
    e.preventDefault();
  };

  const col = (s: VoiceSide, pct: number, right?: boolean) => (
    <div className={cn("min-w-0", right && "text-right")}>
      <span className="block truncate text-[13px] text-ink-2">{s.label}</span>
      <span className="num-hero mt-1 block text-ink">
        {pct}
        <span className="ml-0.5 align-top text-[24px] leading-[1.3] text-ink-3">%</span>
      </span>
      <span className="num mt-1.5 block text-[12px] text-ink-3">{odds?.[s.label] ?? fairAmerican(pct)}</span>
    </div>
  );

  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        {col(a, leftPct)}
        {col(b, 100 - leftPct, true)}
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={interactive ? 0 : -1}
        aria-label={`${a.label} chance`}
        aria-valuemin={1}
        aria-valuemax={99}
        aria-valuenow={leftPct}
        aria-valuetext={`${a.label} ${leftPct}%, ${b.label} ${100 - leftPct}%`}
        aria-disabled={!interactive || undefined}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          if (!interactive) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        className={cn("group relative mt-2 h-11 touch-none select-none rounded-full outline-offset-2", interactive ? "cursor-grab active:cursor-grabbing" : "cursor-default")}
      >
        <span className="absolute inset-x-0 top-1/2 flex h-2 -translate-y-1/2 gap-[3px]">
          <span className="h-full rounded-full bg-ink" style={{ width: `${leftPct}%` }} />
          <span className="h-full flex-1 rounded-full bg-surface-3" />
        </span>
        {interactive && (
          <span
            aria-hidden
            className="absolute top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-bg bg-ink shadow-[0_2px_10px_rgb(0_0_0/0.55)] transition-transform duration-[var(--dur-1)] ease-[var(--ease-out)] group-active:scale-[1.12]"
            style={{ left: `${leftPct}%` }}
          />
        )}
      </div>
      {footer}
    </div>
  );
}
