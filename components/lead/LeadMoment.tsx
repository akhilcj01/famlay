"use client";

import { CheckIcon, ExportIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { markLeadMomentSeenAction } from "@/app/actions";
import { useRivalryShare } from "@/components/rivalry/useRivalryShare";
import type { LeadMomentData } from "@/lib/lead-moment";
import { DUR, EASE_IN, EASE_IN_OUT, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";

/**
 * Mount point for Home, the rivalry page and the settled bet page. `events` come newest first from
 * the server, already fresh, celebratory and unseen for this USER (LeadMomentSeen, any device). The
 * first one opens and is marked seen on the server the moment it opens, so a reload, another
 * surface or another phone never replays it. One per page view.
 */
export function LeadMomentGate({ events, delayMs = 0 }: { events: LeadMomentData[]; delayMs?: number }) {
  const [data, setData] = useState<LeadMomentData | null>(null);
  const opened = useRef<string | null>(null);
  useEffect(() => {
    const next = events[0];
    if (!next || opened.current) return;
    // The bet page waits for its own result beat (count-up + burst, ~1.2s) before the moment opens.
    const t = window.setTimeout(() => {
      if (opened.current) return;
      opened.current = next.id;
      setData(next);
      // Fire and forget: a failed write only means the moment may show once more somewhere.
      void markLeadMomentSeenAction(next.id).catch(() => {});
    }, delayMs);
    return () => window.clearTimeout(t);
  }, [events, delayMs]);
  const close = useCallback(() => setData(null), []);
  return <AnimatePresence>{data && <LeadMoment key={data.id} data={data} onClose={close} />}</AnimatePresence>;
}

/** One number that rolls from `from` to `to` (old slides up and out, new comes up from below). */
function Roll({ from, to, play, delay, className }: { from: number; to: number; play: boolean; delay: number; className?: string }) {
  const changed = from !== to;
  const [shown, setShown] = useState(play && changed ? from : to);
  useEffect(() => {
    if (!play || !changed) return;
    const t = window.setTimeout(() => setShown(to), delay * 1000);
    return () => window.clearTimeout(t);
  }, [play, changed, to, delay]);
  return (
    <span className={cn("relative inline-grid overflow-hidden transition-colors duration-[var(--dur-4)]", className)} style={{ lineHeight: 0.8, clipPath: "inset(0)" }}>
      <AnimatePresence initial={false}>
        <motion.span
          key={shown}
          className="col-start-1 row-start-1 block text-center"
          initial={play ? { y: "100%", opacity: 0 } : false}
          animate={{ y: "0%", opacity: 1 }}
          exit={{ y: "-100%", opacity: 0, transition: { duration: DUR[4], ease: EASE_IN_OUT } }}
          transition={{ duration: DUR[4], ease: EASE_IN_OUT }}
        >
          {shown}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Mono({ s }: { s: LeadMomentData["me"] }) {
  return (
    <span
      aria-hidden
      className="grid h-16 w-16 place-items-center rounded-[14px] text-[24px] font-semibold leading-none text-ink"
      style={{ backgroundColor: `color-mix(in srgb, ${s.color} 16%, var(--color-surface-2))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${s.color} 28%, transparent)` }}
    >
      {s.initial}
    </span>
  );
}

const share = (r: { w: number; l: number }) => (r.w + r.l ? r.w / (r.w + r.l) : 0.5);

/**
 * The lead moment (DIRECTION §4.15): full-bleed, one beat. The record rolls from before to after
 * (only the changed number moves), the ahead bar slides to the new share, then the headline and the
 * actions settle in. No particles, no glow. Reduced motion: final values, opacity fade only.
 */
export function LeadMoment({ data, onClose }: { data: LeadMomentData; onClose: () => void }) {
  const reduce = !!useReducedMotion();
  const play = !reduce;
  const titleId = useId();
  const descId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const { share: doShare, status, busy } = useRivalryShare({
    friendId: data.share.friendId,
    link: data.share.url && data.share.imageUrl ? { url: data.share.url, imageUrl: data.share.imageUrl } : null,
    title: data.share.title,
    text: data.share.text,
  });
  const [shownAfter, setShownAfter] = useState(!play);

  // Beat timings (s): content in 0 → 0.24, roll at 0.32 for 0.4, copy at 0.56, actions at 0.68.
  const ROLL_AT = 0.32;
  useEffect(() => {
    if (!play) return;
    const t = window.setTimeout(() => setShownAfter(true), ROLL_AT * 1000);
    return () => window.clearTimeout(t);
  }, [play]);

  // Focus, Esc, focus trap, scroll lock.
  useEffect(() => {
    opener.current = document.activeElement;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus the dialog itself: the screen reader reads its name and description, and no focus ring
    // lands on Share before the user has done anything. Tab goes to Share, then Done.
    const t = window.setTimeout(() => panel.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      const els = [...panel.current.querySelectorAll<HTMLElement>("button, a[href], [tabindex]:not([tabindex='-1'])")].filter((el) => !el.hasAttribute("disabled"));
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      const inside = panel.current.contains(document.activeElement) && document.activeElement !== panel.current;
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [onClose]);

  const onShare = async () => {
    const r = await doShare();
    if (r === "shared") onClose();
  };

  const rec = shownAfter ? data.after : data.before;
  const lead = rec.w - rec.l;
  const fade = (delay: number) =>
    reduce
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: DUR[3] } }
      : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: DUR[3], ease: EASE_OUT, delay } };
  const copied = status === "Link copied";

  return (
    <motion.div
      className="fixed inset-0 z-[80] flex flex-col overflow-y-auto"
      style={{ backgroundColor: "var(--color-bg)" }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: DUR[3], ease: EASE_IN } }}
      transition={{ duration: DUR[3], ease: EASE_OUT }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      data-lead-moment
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        style={{ outline: "none" }}
        className="mx-auto flex w-full max-w-[400px] flex-1 flex-col px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-[max(56px,env(safe-area-inset-top))]"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        <div className="flex flex-1 flex-col justify-center" onClick={(e) => e.target === e.currentTarget && onClose()}>
          <motion.p {...fade(0)} className="text-center text-micro text-ink-2">
            {data.kicker}
          </motion.p>

          {/* Scoreboard: you left, them right, record between. */}
          <motion.div {...fade(0)} className="mt-6 grid grid-cols-[1fr_auto_1fr] items-center gap-3" aria-hidden>
            <div className="flex flex-col items-center gap-2">
              <Mono s={data.me} />
              <span className="text-label font-semibold">You</span>
            </div>
            <p className="num-hero flex items-center gap-3 text-[88px]! leading-none!">
              <Roll from={data.before.w} to={data.after.w} play={play} delay={ROLL_AT} className={lead >= 0 ? "text-ink" : "text-ink-3"} />
              <span className="text-ink-3">–</span>
              <Roll from={data.before.l} to={data.after.l} play={play} delay={ROLL_AT} className={lead <= 0 ? "text-ink" : "text-ink-3"} />
            </p>
            <div className="flex min-w-0 flex-col items-center gap-2">
              <Mono s={data.them} />
              <span className="max-w-full truncate text-label font-semibold">{data.them.name}</span>
            </div>
          </motion.div>

          {/* Ahead bar: your share of decided games, sliding from before to after. */}
          <motion.div {...fade(0)} className="relative mt-6 h-1 overflow-hidden rounded-full" aria-hidden style={{ backgroundColor: `color-mix(in srgb, ${data.them.color === data.me.color ? "var(--color-ink-3)" : data.them.color} 55%, transparent)` }}>
            <motion.span
              className="absolute inset-y-0 left-0 block w-full origin-left"
              style={{ backgroundColor: data.me.color }}
              initial={{ scaleX: play ? share(data.before) : share(data.after) }}
              animate={{ scaleX: share(data.after) }}
              transition={{ duration: DUR[5], ease: EASE_IN_OUT, delay: ROLL_AT }}
            />
          </motion.div>

          <motion.h2 {...fade(play ? 0.56 : 0)} id={titleId} className="title-lg mt-8 text-balance text-center">
            {data.headline}
          </motion.h2>
          <motion.p {...fade(play ? 0.56 : 0)} id={descId} className="mt-2 text-balance text-center text-body text-ink-2">
            {data.subline}
          </motion.p>
          {data.streak && (
            <motion.p {...fade(play ? 0.56 : 0)} className="mt-3 flex items-baseline justify-center gap-2 text-label">
              <span className="num-sm text-gold">{data.streak.text}</span>
              <span className="text-ink-2">{data.streak.label}</span>
            </motion.p>
          )}
          <p className="sr-only">
            Head to head: you {data.after.w}, {data.them.name} {data.after.l}
            {data.pushes ? `, ${data.pushes} push${data.pushes === 1 ? "" : "es"}` : ""}. Was {data.before.w} to {data.before.l}.
          </p>
        </div>

        <motion.div {...fade(play ? 0.68 : 0)} className="mt-10 grid gap-2">
          <button
            type="button"
            onClick={() => void onShare()}
            disabled={busy}
            aria-busy={busy || undefined}
            className="press flex h-12 items-center justify-center gap-2 rounded-[10px] bg-ink text-body font-semibold text-bg disabled:opacity-70"
          >
            {copied ? <CheckIcon size={18} weight="bold" aria-hidden /> : <ExportIcon size={18} weight="bold" aria-hidden />}
            {copied ? "Link copied" : status === "Link ready. Tap Share again" ? "Link ready, tap to share" : "Share"}
          </button>
          <button type="button" onClick={onClose} className="press flex h-12 items-center justify-center rounded-[10px] border border-line-strong text-body font-semibold hover:bg-surface-2">
            Done
          </button>
          <p className="sr-only" aria-live="polite">
            {status}
          </p>
        </motion.div>
      </div>
    </motion.div>
  );
}
