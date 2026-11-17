"use client";

import { CaretLeftIcon, CaretRightIcon, CheckIcon, ExportIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useHydrated } from "@/lib/use-hydrated";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Slide } from "@/lib/wrapped-slides";
import { DUR, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";
import { claimCelebration, winConfetti } from "./confetti";
import { BadgeIcon } from "./BadgeIcon";
import { SplitBar } from "./market/SplitBar";

/**
 * The share a slide carries, when it carries one: a W-L record ("11-4", "7-3 against them") or a
 * percent ("40% of your calls"). Read from the slide's own copy so the split bar never shows a
 * number the slide doesn't already print.
 */
function slideShare(s: Slide): number | null {
  const rec = /^(\d+)-(\d+)$/.exec(s.big) ?? /^(\d+)-(\d+)(?!\d)/.exec(s.headline);
  if (rec) {
    const w = Number(rec[1]);
    const l = Number(rec[2]);
    return w + l > 0 ? w / (w + l) : null;
  }
  const pct = /^(\d+)%/.exec(s.headline);
  return pct ? Number(pct[1]) / 100 : null;
}

/** Archivo is subset to scoreboard glyphs, so only a count, a record or a price gets the condensed numerals. */
const isNumeral = (big: string) => /^[\d\s+\-\u2212\u2013%.,:WLT]+$/.test(big);

/** Hero size by length: a count or a record goes as big as the screen allows, a name steps down. */
function heroSize(big: string): string {
  const n = big.length;
  if (isNumeral(big)) {
    if (n <= 3) return "clamp(96px, 42vw, 176px)";
    if (n <= 5) return "clamp(88px, 34vw, 144px)";
    return "clamp(64px, 23vw, 104px)";
  }
  if (n <= 5) return "clamp(64px, 22vw, 96px)";
  if (n <= 8) return "clamp(56px, 17vw, 80px)";
  if (n <= 12) return "clamp(44px, 13vw, 64px)";
  return "clamp(36px, 10.5vw, 52px)";
}

const SLIDE_MS = 5200;

/** Story-style recap: tap right/left to move, hold to pause, auto-advances. */
export function WrappedStory({
  slides,
  shareUrl,
  periods,
  period,
  basePath,
  startAt = 0,
}: {
  slides: Slide[];
  /** absolute public share URL for this story, without query (lib/url.ts absoluteUrl("/wrapped/u/Akhil")) */
  shareUrl: string;
  periods: { id: string; label: string }[];
  period: string;
  /** where period chips link to */
  basePath: string;
  startAt?: number;
}) {
  const [i, setI] = useState(Math.min(Math.max(0, startAt), slides.length - 1));
  const [paused, setPaused] = useState(false);
  const hydrated = useHydrated();
  const reduce = useReducedMotion();
  const [copied, setCopied] = useState(false);
  const holdStart = useRef(0);
  const s = slides[i];

  const next = useCallback(() => setI((x) => Math.min(slides.length - 1, x + 1)), [slides.length]);
  const prev = useCallback(() => setI((x) => Math.max(0, x - 1)), []);

  useEffect(() => {
    if (paused || i >= slides.length - 1) return;
    const t = setTimeout(next, SLIDE_MS);
    return () => clearTimeout(t);
  }, [i, paused, next, slides.length]);

  // Once per story + period + slide content on this device, not on every revisit or swipe back.
  useEffect(() => {
    if (!s || (s.id !== "biggest" && s.id !== "outro" && s.id !== "champ")) return;
    if (claimCelebration(`wrapped:${shareUrl}:${period}:${s.id}:${s.big}`)) winConfetti();
  }, [s, shareUrl, period]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  async function share() {
    const url = `${shareUrl}?period=${period}&slide=${i}`;
    const text = `${s.kicker}: ${s.big} ${s.headline}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Famlay Wrapped", text, url });
        return;
      } catch {
        /* cancelled */
      }
    }
    await navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  if (!s) return null;
  const split = slideShare(s);
  // Gold has two jobs here: rank 1 and a streak. Everything else is ink.
  const gold = s.id === "streak" || s.id === "champ";
  const rise = (delay: number) => ({
    initial: hydrated ? (reduce ? { opacity: 0 } : { opacity: 0, y: 8 }) : false,
    animate: { opacity: 1, y: 0 },
    transition: { duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : delay },
  });
  return (
    <div>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
        {periods.map((p) => (
          <Link key={p.id} href={`${basePath}?period=${p.id}`} replace aria-current={p.id === period ? "page" : undefined} data-selected={p.id === period ? "" : undefined} className="chip shrink-0">
            {p.label}
          </Link>
        ))}
      </div>

      {/* The slide: full bleed on the canvas. No frame, no texture; the numeral is the picture. */}
      <div
        className="relative -mx-4 mt-3 flex h-[calc(100dvh-336px)] min-h-[420px] cursor-pointer select-none flex-col overflow-hidden border-b border-line px-4 lg:mx-0 lg:h-[min(560px,calc(100dvh-300px))] lg:px-0"
        onPointerDown={() => {
          holdStart.current = Date.now();
          setPaused(true);
        }}
        onPointerUp={(e) => {
          setPaused(false);
          if (Date.now() - holdStart.current > 300) return; // it was a hold, not a tap
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          if (e.clientX - r.left < r.width / 3) prev();
          else next();
        }}
        onPointerLeave={() => setPaused(false)}
        role="region"
        aria-roledescription="carousel"
        aria-label={`Wrapped slide ${i + 1} of ${slides.length}`}
      >
        <div className="flex shrink-0 gap-[3px]">
          {slides.map((x, j) => (
            <div key={x.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-surface-3">
              {j < i ? (
                <div className="h-full w-full rounded-full bg-ink" />
              ) : j === i ? (
                <div
                  key={i}
                  className="h-full rounded-full bg-ink"
                  style={
                    i === slides.length - 1
                      ? { width: "100%" }
                      : { width: 0, animation: `wrapfill ${SLIDE_MS}ms linear forwards`, animationPlayState: paused ? "paused" : "running" }
                  }
                />
              ) : null}
            </div>
          ))}
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={s.id} initial={false} exit={{ opacity: 0 }} transition={{ duration: DUR[1], ease: EASE_OUT }} className="flex min-h-0 flex-1 flex-col pb-5 pt-4">
            <motion.p {...rise(0)} className="text-[13px] leading-5 text-ink-3">
              {s.kicker}
            </motion.p>
            <div className="mt-auto">
              {s.badges && s.badges.length > 0 && (
                <motion.div {...rise(0.04)} className="mb-4 flex gap-2">
                  {s.badges.map((b, k) => (
                    <BadgeIcon key={k} icon={b.icon} tier={b.tier} unlocked size={40} />
                  ))}
                </motion.div>
              )}
              <motion.p {...rise(0.04)} className={cn("break-words", isNumeral(s.big) ? "num-hero" : "font-medium tracking-[-0.035em]", gold ? "text-gold" : "text-ink")} style={{ fontSize: heroSize(s.big), lineHeight: isNumeral(s.big) ? 0.9 : 1 }}>
                {s.big}
              </motion.p>
              {split != null && (
                <motion.div {...rise(0.08)} className="mt-5">
                  <SplitBar left={split} />
                </motion.div>
              )}
              <motion.p {...rise(0.1)} className="mt-5 text-[22px] leading-[1.2] tracking-[-0.02em] text-ink">
                {s.headline}
              </motion.p>
              <motion.p {...rise(0.14)} className="mt-1.5 text-[15px] leading-[1.45] text-ink-3">
                {s.sub}
              </motion.p>
            </div>
          </motion.div>
        </AnimatePresence>

        <div className="flex shrink-0 items-center justify-between pb-3 text-[13px] text-ink-3">
          <span className="text-ink-2">Famlay</span>
          <span className="num">
            {i + 1}/{slides.length}
          </span>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2">
        <button onClick={prev} disabled={i === 0} className="press grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3 disabled:opacity-30" aria-label="Previous slide">
          <CaretLeftIcon size={18} aria-hidden />
        </button>
        <button onClick={share} className="press flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-medium text-bg">
          {copied ? <CheckIcon size={16} aria-hidden /> : <ExportIcon size={16} aria-hidden />}
          {copied ? "Link copied" : "Share this card"}
        </button>
        <button onClick={next} disabled={i === slides.length - 1} className="press grid h-12 w-12 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3 disabled:opacity-30" aria-label="Next slide">
          <CaretRightIcon size={18} aria-hidden />
        </button>
      </div>
    </div>
  );
}
