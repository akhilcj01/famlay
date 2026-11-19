"use client";

import { ArrowUpIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { lineUpdateAction } from "@/app/actions";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { timeAgo } from "@/lib/util";
import { ListeningStrip, MicButton } from "../MicButton";
import { Monogram } from "./Monogram";

export type LiveUpdateView = { id: string; text: string; summary: string | null; /** Posted by the scores feed, not a person. */ feed?: boolean; createdAt: string; user: { id: string; username: string } };

const MAX = 280;

/**
 * The bet page's "Live" section: what people have posted mid-game ("Halftime, 3-2 Colombia") with
 * the one-line read on what it did to the prices, and one field to add the next update, typed or
 * spoken. Posting re-prices the open lines on the server; the page then refreshes so the percents,
 * move arrows and sparkline show it. Picks already locked keep their odds.
 * `canPost` is decided on the server (the creator, anyone with a pick, the bet's group).
 */
export function LiveUpdates({ betId, updates, canPost, open, left, meId }: { betId: string; updates: LiveUpdateView[]; canPost: boolean; open: boolean; /** how many more updates this bet can take */ left: number; meId: string | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const field = useRef<HTMLInputElement>(null);
  const speech = useSpeech({ onText: (t) => setText(t.slice(0, MAX)) });

  useEffect(() => {
    if (speech.error === "denied" || speech.error === "failed") field.current?.focus();
  }, [speech.error]);

  function post(e: React.FormEvent) {
    e.preventDefault();
    const said = text.replace(/\s+/g, " ").trim();
    if (said.length < 2 || busy) return;
    if (speech.listening) speech.stop();
    setError(null);
    setNote(null);
    start(async () => {
      const r = await lineUpdateAction({ betId, text: said });
      if (r?.error) {
        setError(r.error);
        return;
      }
      setText("");
      setNote(r?.moved ? `${r.moved} ${r.moved === 1 ? "line" : "lines"} moved.` : "Posted. No line moved.");
      router.refresh();
    });
  }

  const showField = open && canPost && left > 0;
  return (
    <div>
      {updates.length === 0 ? (
        !(open && canPost) && <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">{open ? "No updates yet." : "No updates were posted."}</p>
      ) : (
        <ol className="mt-1 divide-y divide-line">
          {updates.map((u) => (
            <li key={u.id} className="flex items-start gap-3 py-3">
              {u.feed ? (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line" aria-hidden>
                  <span className="live-dot block h-2 w-2 rounded-full bg-yes" />
                </span>
              ) : (
                <Monogram id={u.user.id} name={u.user.username} size={32} />
              )}
              <div className="min-w-0 flex-1 pt-px">
                <p className="text-[15px] leading-[1.4] text-ink">{u.text}</p>
                {u.summary && <p className="mt-1 text-[13px] leading-[1.45] text-ink-2">{u.summary}</p>}
                <p className="mt-1 text-[13px] leading-5 text-ink-3">
                  {u.feed ? (u.text.startsWith("Sportsbooks now") ? "Sportsbooks" : u.text.startsWith("Kalshi now") ? "Kalshi" : "Live score") : u.user.id === meId ? "You" : u.user.username}
                  <span aria-hidden> · </span>
                  <time dateTime={u.createdAt} className="num" suppressHydrationWarning>
                    {timeAgo(u.createdAt)}
                  </time>
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}

      {showField && (
        <form onSubmit={post} className="mt-3">
          <div className="flex h-14 items-center gap-1.5 rounded-full border border-line bg-surface-2 pl-5 pr-1.5 transition-colors duration-[var(--dur-1)] focus-within:border-line-strong">
            <label htmlFor="live-update" className="sr-only">
              Add a live update
            </label>
            <input
              ref={field}
              id="live-update"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX}
              autoComplete="off"
              enterKeyHint="send"
              disabled={busy}
              placeholder={speech.listening ? "Listening…" : "Halftime, 3-2 Colombia"}
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-3 disabled:opacity-60"
            />
            {speech.listening && <ListeningStrip className="mr-1" />}
            <MicButton supported={speech.supported} listening={speech.listening} onToggle={() => speech.toggle(text)} className={speech.listening ? undefined : "bg-surface-3"} />
            <button type="submit" disabled={busy || text.trim().length < 2} aria-busy={busy} className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-40" aria-label="Post update">
              {busy ? <span className="live-dot block h-2 w-2 rounded-full bg-bg" aria-hidden /> : <ArrowUpIcon size={20} aria-hidden />}
            </button>
          </div>
          <div aria-live="polite" className="min-h-5 pl-5 pt-2 text-[13px] leading-5">
            {busy ? (
              <p className="text-ink-2">Reading the game and moving the lines. This can take a few seconds.</p>
            ) : error ? (
              <p className="text-no" role="alert">
                {error}
              </p>
            ) : speech.error && !speech.listening ? (
              <p className="text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>
            ) : note ? (
              <p className="text-ink-2" role="status">
                {note}
              </p>
            ) : (
              <p className="text-ink-3">{updates.length === 0 ? "Post the score as it happens and the odds move. Locked picks keep theirs." : "Locked picks keep their odds. New picks get the new price."}</p>
            )}
          </div>
        </form>
      )}
      {open && canPost && left <= 0 && <p className="mt-3 text-[13px] text-ink-3">This bet has all the updates it can take.</p>}
    </div>
  );
}
