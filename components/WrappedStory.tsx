"use client";

import { CaretLeftIcon, CaretRightIcon, CheckIcon, ExportIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useHydrated } from "@/lib/use-hydrated";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Slide } from "@/lib/wrapped-slides";
import { cn } from "@/lib/util";
import { claimCelebration, winConfetti } from "./confetti";
import { BadgeIcon } from "./BadgeIcon";

const toneText: Record<Slide["tone"], string> = { yes: "text-yes", no: "text-no", gold: "text-gold", ink: "text-ink" };
const toneGlow: Record<Slide["tone"], string> = {
  yes: "shadow-[0_0_120px_-30px_#00f08a]",
  no: "shadow-[0_0_120px_-30px_#ff3d63]",
  gold: "shadow-[0_0_120px_-30px_#ffc940]",
  ink: "shadow-[0_0_120px_-40px_#ffffff]",
};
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
        await navigator.share({ title: "Callit Wrapped", text, url });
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
  return (
    <div>
      <div className="no-scrollbar -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
        {periods.map((p) => (
          <Link
            key={p.id}
            href={`${basePath}?period=${p.id}`}
            replace
            className={cn("shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium", p.id === period ? "border-yes bg-yes-dim text-yes" : "border-line text-mute")}
          >
            {p.label}
          </Link>
        ))}
      </div>

      <div
        className={cn("relative aspect-[9/14] w-full select-none overflow-hidden rounded-[14px] border border-line bg-panel", toneGlow[s.tone])}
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
        <div className="absolute inset-x-3 top-3 z-10 flex gap-1">
          {slides.map((x, j) => (
            <div key={x.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
              {j < i ? (
                <div className="h-full w-full bg-ink" />
              ) : j === i ? (
                <div
                  key={i}
                  className="h-full bg-ink"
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

        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:radial-gradient(circle_at_1px_1px,#fff_1px,transparent_0)] [background-size:18px_18px]" />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={s.id}
            initial={hydrated ? { opacity: 0, y: 24 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -24 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className="absolute inset-0 flex flex-col justify-center px-7"
          >
            <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-mute">{s.kicker}</p>
            {s.badges && s.badges.length > 0 && (
              <motion.div initial={hydrated ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.1 }} className="mt-4 flex gap-2">
                {s.badges.map((b, k) => (
                  <BadgeIcon key={k} icon={b.icon} tier={b.tier} unlocked size={40} />
                ))}
              </motion.div>
            )}
            <motion.p
              initial={hydrated ? { scale: 0.6, opacity: 0 } : false}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.15 }}
              className={cn(
                "num mt-3 break-words font-medium leading-[0.95] tracking-tight",
                s.big.length > 12 ? "text-[clamp(36px,11vw,56px)]" : "text-[clamp(44px,15vw,80px)]",
                toneText[s.tone],
              )}
            >
              {s.big}
            </motion.p>
            <motion.p initial={hydrated ? { opacity: 0, y: 8 } : false} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="mt-3 text-2xl font-medium leading-tight">
              {s.headline}
            </motion.p>
            <motion.p initial={hydrated ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ delay: 0.45 }} className="mt-2 text-sm text-ink/70">
              {s.sub}
            </motion.p>
          </motion.div>
        </AnimatePresence>

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between px-5 pb-4 text-[11px] font-medium uppercase tracking-[0.2em] text-mute">
          <span>Callit</span>
          <span className="num">
            {i + 1}/{slides.length}
          </span>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <button onClick={prev} disabled={i === 0} className="rounded-xl border border-line px-4 py-3 text-sm font-medium text-mute disabled:opacity-30" aria-label="Previous slide">
          <CaretLeftIcon size={20} aria-hidden />
        </button>
        <motion.button whileTap={{ scale: 0.98 }} onClick={share} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-yes py-3 text-sm font-medium uppercase tracking-wider text-black">
          {copied ? <CheckIcon size={18} weight="bold" aria-hidden /> : <ExportIcon size={18} weight="bold" aria-hidden />}
          {copied ? "Link copied" : "Share this card"}
        </motion.button>
        <button onClick={next} disabled={i === slides.length - 1} className="rounded-xl border border-line px-4 py-3 text-sm font-medium text-mute disabled:opacity-30" aria-label="Next slide">
          <CaretRightIcon size={20} aria-hidden />
        </button>
      </div>
    </div>
  );
}
