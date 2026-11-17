"use client";

import { MicrophoneIcon, StopIcon } from "@phosphor-icons/react";
import { useState, useTransition } from "react";
import { askAdvisorAction } from "@/app/actions";
import type { Advice } from "@/lib/advisor/ask";
import { useSpeech } from "@/lib/use-speech";
import { cn } from "@/lib/util";

/**
 * Ask about a real game, typed or spoken: "will they score on this drive?", "is the over any
 * good?". On a bet that follows a game the question is about that game; elsewhere the game is found
 * from the words. The answer shows the facts it was built from, so it can be checked.
 */
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

export function AskBox({ gameRef, examples }: { gameRef?: string | null; examples: string[] }) {
  const [q, setQ] = useState("");
  const [thread, setThread] = useState<{ q: string; a: Advice }[]>([]);
  const [pending, start] = useTransition();
  const speech = useSpeech({ onText: setQ });

  const send = (text: string) => {
    const question = text.trim();
    if (question.length < 3 || pending) return;
    if (speech.listening) speech.stop();
    setQ("");
    start(async () => {
      const a = await askAdvisorAction({ question, gameRef: gameRef ?? null });
      setThread((t) => [...t, { q: question, a }].slice(-6));
    });
  };

  return (
    <div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send(q);
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={400}
          enterKeyHint="send"
          aria-label="Ask about this game"
          placeholder={speech.listening ? "Listening" : examples[0]}
          className="h-11 min-w-0 flex-1 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none"
        />
        {speech.supported && (
          <button type="button" onClick={() => speech.toggle()} aria-label={speech.listening ? "Stop listening" : "Ask by voice"} aria-pressed={speech.listening} className={cn("press flex h-11 w-11 shrink-0 items-center justify-center rounded-full border", speech.listening ? "border-ink bg-ink text-bg" : "border-line text-ink-2")}>
            {speech.listening ? <StopIcon size={18} aria-hidden /> : <MicrophoneIcon size={18} aria-hidden />}
          </button>
        )}
        <button type="submit" disabled={pending || q.trim().length < 3} className="press h-11 shrink-0 rounded-full bg-ink px-4 text-[15px] font-medium text-bg disabled:opacity-40">
          {pending ? "Thinking" : "Ask"}
        </button>
      </form>
      {thread.length === 0 && !pending && (
        <div className="mt-2 flex flex-wrap gap-2">
          {examples.slice(1).map((x) => (
            <button key={x} type="button" onClick={() => send(x)} className="chip text-ink-2">
              {x}
            </button>
          ))}
        </div>
      )}
      <ul className="mt-1" aria-live="polite">
        {thread.map(({ q: asked, a }, i) => (
          <li key={i} className="border-t border-line py-4 first:mt-3">
            <p className="text-[13px] text-ink-3">{asked}</p>
            {a.game && (
              <p className="mt-1 text-[13px] text-ink-3">
                {a.game}
                {a.live ? " · live" : ""}
              </p>
            )}
            {(a.chance != null || a.read) && (
              <p className="mt-2 flex items-baseline gap-3">
                {a.chance != null && <span className="font-score text-[28px] leading-none text-ink">{pct(a.chance)}</span>}
                {a.read && <span className={cn("text-[13px]", a.read === "good price" ? "text-yes" : a.read === "poor price" ? "text-no" : "text-ink-2")}>{a.read === "no price" ? "No posted price to compare" : a.read.replace(/^./, (c) => c.toUpperCase())}</span>}
              </p>
            )}
            <p className="mt-2 max-w-[62ch] text-[15px] leading-[1.5] text-ink">{a.answer}</p>
            {a.lean && (
              <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">
                <span className="text-ink">Advisor's lean: {pct(a.lean.chance)}.</span> {a.lean.why} {a.lean.trusted ? "" : "This is its own opinion and has not yet earned trust over the market's number; see its record on the Advisor tab."}
              </p>
            )}
            {a.facts.length > 0 && (
              <details className="group mt-1">
                <summary className="flex min-h-11 cursor-pointer list-none items-center text-[13px] text-ink-3 [&::-webkit-details-marker]:hidden">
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
          </li>
        ))}
      </ul>
      {thread.length > 0 && <p className="text-[13px] leading-[1.45] text-ink-3">An estimate from this game and posted prices, not a prediction. It can be wrong.</p>}
    </div>
  );
}
