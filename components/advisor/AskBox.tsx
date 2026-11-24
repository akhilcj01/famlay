"use client";

import { ArrowUpIcon, MicrophoneIcon, StopIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { askAdvisorAction } from "@/app/actions";
import type { Advice } from "@/lib/advisor/ask";
import { useSpeech } from "@/lib/use-speech";
import { cn } from "@/lib/util";
import { LegList } from "@/components/lines/LegList";
import { PlacedIt } from "@/components/lines/PlacedIt";

/**
 * A conversation with Fam, typed or spoken, laid out as a chat: what you asked on the right, Fam's
 * reply under it on the left, newest at the bottom, and the box to type in always in reach. Each
 * question goes up with the last few turns, so "what do you mean by that" is about what was just
 * said. On a bet that follows a game the conversation is about that game.
 */
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

/**
 * Fam's answer, laid out to be read: a blank line starts a new paragraph, and a numbered or bulleted
 * line ("1. Brunson 25+ points…", "- …") is a row of a list with its marker in its own column, so
 * five picks read as five picks rather than one block of text.
 */
function AnswerText({ text }: { text: string }) {
  const item = (l: string) => /^(\d{1,2}[.)]|[-•·])\s+(.*)$/.exec(l);
  // Each line is its own paragraph, except that list rows next to each other make one list.
  const blocks: string[][] = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    const last = blocks.at(-1);
    if (last && item(l) && item(last[0])) last.push(l);
    else blocks.push([l]);
  }
  return (
    <div className="mt-2 max-w-[62ch] space-y-3 text-[15px] leading-[1.55] text-ink">
      {blocks.map((lines, b) =>
        item(lines[0]) ? (
          <ol key={b} className="space-y-2.5">
            {lines.map((l, k) => {
              const m = item(l)!;
              return (
                <li key={k} className="flex gap-3">
                  <span aria-hidden className="w-5 shrink-0 text-right tabular-nums text-ink-3">
                    {/^\d/.test(m[1]) ? m[1].replace(/[.)]$/, "") : "·"}
                  </span>
                  <span className="min-w-0">{m[2]}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p key={b}>{lines.join(" ")}</p>
        ),
      )}
    </div>
  );
}
type Turn = { q: string; a: Advice | null };

/** Where a conversation is kept on this device, so leaving the page and coming back finds it as it was. */
const storeKey = (gameRef: string | null | undefined) => `famlay:fam:${gameRef ?? "main"}`;
/** A conversation idle this long starts fresh. */
const STALE_MS = 12 * 3_600_000;

export function AskBox({ gameRef, examples, pinned = false }: { gameRef?: string | null; examples: string[]; /** Keep the input at the bottom of the screen (the Fam tab), rather than in the page. */ pinned?: boolean }) {
  const [q, setQ] = useState("");
  const [thread, setThread] = useState<Turn[]>([]);
  const [restored, setRestored] = useState(false);
  // The conversation on this device, read once. A question still waiting when the page was left is dropped.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(gameRef)) ?? "null") as { at: number; thread: Turn[] } | null;
      if (saved && Date.now() - saved.at < STALE_MS && Array.isArray(saved.thread)) setThread(saved.thread.filter((t) => t && typeof t.q === "string" && t.a));
    } catch {
      /* nothing kept, or storage is off */
    }
    setRestored(true);
  }, [gameRef]);
  useEffect(() => {
    if (!restored) return;
    try {
      const done = thread.filter((t) => t.a);
      if (done.length) localStorage.setItem(storeKey(gameRef), JSON.stringify({ at: Date.now(), thread: done.slice(-30) }));
      else localStorage.removeItem(storeKey(gameRef));
    } catch {
      /* storage is off: the conversation lasts as long as the page */
    }
  }, [thread, restored, gameRef]);
  const speech = useSpeech({ onText: setQ });
  const last = useRef<HTMLLIElement>(null);
  const pending = thread.some((t) => t.a == null);
  // On a phone the keyboard covers the bottom of the page without moving anything fixed there, and
  // the browser then scrolls the box into view and draws the caret away from it. So while the
  // keyboard is up the box is moved to sit on top of it, by however much of the screen it covers.
  const [lift, setLift] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!pinned || !vv) return;
    const place = () => {
      const covered = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      setLift(covered > 120 ? covered : 0);
    };
    place();
    vv.addEventListener("resize", place);
    vv.addEventListener("scroll", place);
    return () => {
      vv.removeEventListener("resize", place);
      vv.removeEventListener("scroll", place);
    };
  }, [pinned]);

  // A new message, or its answer arriving, is brought into view.
  useEffect(() => {
    if (thread.length) last.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" });
  }, [thread]);

  const send = async (text: string) => {
    const question = text.trim();
    if (question.length < 3 || pending) return;
    if (speech.listening) speech.stop();
    setQ("");
    const history = thread
      .filter((t): t is { q: string; a: Advice } => t.a != null)
      .slice(-6)
      .map((t) => ({ q: t.q.slice(0, 400), answer: t.a.answer.slice(0, 2500), facts: t.a.facts.slice(0, 30).map((f) => f.slice(0, 1200)), game: t.a.game?.slice(0, 200) ?? null }));
    setThread((t) => [...t, { q: question, a: null }].slice(-30));
    const a = await askAdvisorAction({ question, gameRef: gameRef ?? null, history }).catch((): Advice => ({ game: null, live: false, answer: "Something went wrong answering that. Try again.", chance: null, read: null, facts: [], source: "facts" }));
    setThread((t) => t.map((x) => (x.a == null && x.q === question ? { ...x, a } : x)));
  };

  return (
    <div>
      {thread.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {examples.slice(1).map((x) => (
            <button key={x} type="button" onClick={() => send(x)} className="chip text-ink-2">
              {x}
            </button>
          ))}
        </div>
      )}

      <ol className="space-y-5" aria-live="polite" aria-label="Conversation">
        {thread.map(({ q: asked, a }, i) => (
          <li key={i} ref={i === thread.length - 1 ? last : undefined} className="scroll-mt-20">
            <p className="ml-auto w-fit max-w-[85%] rounded-[18px] rounded-br-[6px] bg-surface-3 px-4 py-2.5 text-[15px] leading-[1.45] text-ink">{asked}</p>
            <div className="mt-3 max-w-[92%]">
              <p className="text-[13px] font-medium text-ink-2">Fam</p>
              {!a ? (
                <p className="mt-1 text-[15px] text-ink-3" role="status">
                  Thinking
                </p>
              ) : (
                <>
                  {a.game && (
                    <p className="mt-1 text-[13px] text-ink-3">
                      {a.game}
                      {a.live ? " · live" : ""}
                    </p>
                  )}
                  {(a.chance != null || (a.read && a.read !== "no price")) && (
                    <p className="mt-2 flex items-baseline gap-3">
                      {a.chance != null && <span className="font-score text-[28px] leading-none text-ink">{pct(a.chance)}</span>}
                      {a.chance != null && !a.read && <span className="text-[13px] text-ink-2">chance it all hits</span>}
                      {a.read && a.read !== "no price" && <span className={cn("text-[13px]", a.read === "good price" ? "text-yes" : a.read === "poor price" ? "text-no" : "text-ink-2")}>{a.read.replace(/^./, (c) => c.toUpperCase())}</span>}
                    </p>
                  )}
                  <AnswerText text={a.answer} />
                  {a.legs && a.legs.length > 0 && <LegList legs={a.legs} className="mt-3 max-w-[62ch] rounded-[14px] border border-line px-4" />}
                  {a.legs && a.legs.length > 0 && <PlacedIt legs={withBets(a.legs, thread)} />}
                  {a.lean && (
                    <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">
                      <span className="text-ink">Fam's lean: {pct(a.lean.chance)}.</span> {a.lean.why} {a.lean.trusted ? "" : "This is its own opinion and has not yet earned trust over the market's number; see its record on the Fam tab."}
                    </p>
                  )}
                  {a.facts.length > 0 && (
                    <details className="group mt-1">
                      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center text-[13px] text-ink-3 [&::-webkit-details-marker]:hidden">
                        <span className="group-open:hidden">What this is based on</span>
                        <span className="hidden group-open:inline">Hide</span>
                      </summary>
                      <ul className="space-y-1 pb-1 text-[13px] leading-[1.45] text-ink-2">
                        {a.facts.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </div>
          </li>
        ))}
      </ol>
      {thread.length > 0 && (
        <div className="mt-4 flex items-start justify-between gap-3">
          <p className="text-[13px] leading-[1.45] text-ink-3">Estimates from game logs and posted prices, not predictions. They can be wrong.</p>
          <button type="button" onClick={() => setThread([])} disabled={pending} className="flex h-11 shrink-0 items-center text-[13px] text-ink-2 underline underline-offset-2 disabled:opacity-40">
            New chat
          </button>
        </div>
      )}

      <form
        data-slip={pinned ? "" : undefined}
        style={pinned && lift ? { bottom: lift } : undefined}
        className={cn(
          "flex items-center gap-2",
          // Pinned (the Fam tab): a chat's message bar, always at the bottom of the screen. Phones: above the
          // bottom bar. Desktop: the bottom of the window, lined up with the page column beside the rail.
          pinned ? "fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md bg-bg px-4 py-2 lg:bottom-0 lg:left-[var(--rail-w)] lg:max-w-[688px] lg:px-6 lg:pb-6 lg:pt-3" : "mt-4",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          void send(q);
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={400}
          enterKeyHint="send"
          aria-label={gameRef ? "Ask about this game" : "Message Fam"}
          placeholder={speech.listening ? "Listening" : thread.length ? "Ask a follow-up" : examples[0]}
          className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-1 px-4 text-[16px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
        />
        {speech.supported && (
          <button type="button" onClick={() => speech.toggle()} aria-label={speech.listening ? "Stop listening" : "Ask by voice"} aria-pressed={speech.listening} className={cn("press flex h-11 w-11 shrink-0 items-center justify-center rounded-full border", speech.listening ? "border-ink bg-ink text-bg" : "border-line text-ink-2")}>
            {speech.listening ? <StopIcon size={18} aria-hidden /> : <MicrophoneIcon size={18} aria-hidden />}
          </button>
        )}
        <button type="submit" disabled={pending || q.trim().length < 3} aria-label="Send" className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-40">
          <ArrowUpIcon size={18} weight="bold" aria-hidden />
        </button>
      </form>
    </div>
  );
}

/**
 * Legs carried over from an earlier answer (a swap, a drop, "parlay those") come back rebuilt from its
 * text, without what "I placed this" needs to log them; the earlier answer in this chat still has it.
 */
function withBets<L extends { title: string; game: string; bet?: unknown }>(legs: L[], turns: { a: { legs?: L[] } | null }[]): L[] {
  const known = new Map<string, unknown>();
  for (const t of turns) for (const l of t.a?.legs ?? []) if (l.bet) known.set(`${l.title}|${l.game}`, l.bet);
  return legs.map((l) => (l.bet || !known.has(`${l.title}|${l.game}`) ? l : { ...l, bet: known.get(`${l.title}|${l.game}`) }));
}
