"use client";

import { ArrowRightIcon, CaretRightIcon, QrCodeIcon } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "framer-motion";
import Form from "next/form";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createGroupAction } from "@/app/actions";
import { templateHref } from "@/lib/catalog-bet";
import type { ColdStartIdea } from "@/lib/cold-start";
import { DUR, EASE_OUT } from "@/lib/motion";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { ListeningStrip, MicButton } from "./MicButton";
import { Sheet } from "./market/Sheet";


/**
 * Cold start (DIRECTION §4.12 B): a signed-in user with no group and no bets. The prompt as the hero,
 * the line capsule, then plain next steps: get a friend in first (a bet needs someone on the other
 * side; /invite makes the link and QR, no group naming), 3-5 time-of-day catalog ideas as chips, and a group.
 * Tap budget: idea (1) -> "Send to group"/"Post the line" (2) -> "Create group and send" or Copy link (3).
 * An idea opens /new?t={template id}&go=1: the composer parses it in template mode, so it lands on the
 * Send-ready tile with no question ("Other side" is a chip: one group mate, else "A friend").
 */
export function ColdStart({ username, ideas }: { username: string; ideas: ColdStartIdea[] }) {
  const reduce = useReducedMotion();
  const [groupSheet, setGroupSheet] = useState(false);
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const speech = useSpeech({ onText: setText });
  const defaultName = `${username.slice(0, 31)}'s group`;

  // A denied or failed capture hands the field back for typing, text kept (§3.3).
  useEffect(() => {
    if (speech.error === "denied" || speech.error === "failed") field.current?.focus();
  }, [speech.error]);

  return (
    <div className="bleed-desktop">
      {/*
        390: one column (the prompt, the capsule, then two plain next steps).
        1280: the prompt and capsule hold the left column; the two steps sit beside them.
      */}
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:items-start lg:gap-x-16">
        <div className="pt-2 lg:sticky lg:top-[76px] lg:pt-0">
          <p className="text-[13px] text-ink-3">Welcome, {username}</p>
          <h1 className="mt-3 text-[40px] leading-[1.05] tracking-[-0.03em] text-ink lg:text-[56px]">Start a line</h1>
          <p className="mt-3 max-w-[34ch] text-[15px] leading-[1.45] text-ink-2">Say what you and a friend disagree on. Famlay sets a fair line and keeps the record.</p>

          <Form action="/new" className="mt-6 flex h-14 items-center gap-1.5 rounded-full border border-line bg-surface-2 pl-5 pr-1.5 transition-colors duration-[var(--dur-1)] focus-within:border-line-strong">
            <input type="hidden" name="go" value="1" />
            <label htmlFor="cold-composer" className="sr-only">
              What&apos;s the line today?
            </label>
            <input
              ref={field}
              id="cold-composer"
              name="q"
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
              minLength={3}
              maxLength={280}
              autoComplete="off"
              placeholder={speech.listening ? "Listening…" : "What's the line?"}
              className="min-w-0 flex-1 bg-transparent text-[17px] tracking-[-0.01em] outline-none placeholder:text-ink-2"
            />
            {/* While capturing, the level trace and timer sit inside the field next to Stop; the field itself never resizes. */}
            {speech.listening && <ListeningStrip className="mr-1" />}
            <MicButton supported={speech.supported} listening={speech.listening} onToggle={() => speech.toggle(text)} className={speech.listening ? undefined : "bg-surface-3"} />
            <button type="submit" className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg" aria-label="Get the lines">
              <ArrowRightIcon size={20} aria-hidden />
            </button>
          </Form>
          <p className="pl-5 pt-2 text-[13px] text-ink-3">Type it like you&apos;d text it, or tap the mic.</p>
          <div aria-live="polite">{speech.error && !speech.listening && <p className="pl-5 pt-1 text-[13px] text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>}</div>
        </div>

        <ol className="mt-10 lg:mt-0">
          <li className="flex gap-4 border-t border-line py-5">
            <span className="num w-3 shrink-0 pt-0.5 text-[13px] text-ink-3" aria-hidden>
              1
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] leading-[1.3] tracking-[-0.01em] text-ink">Get a friend on it</h2>
              <p className="mt-1 max-w-[40ch] text-[13px] leading-[1.5] text-ink-3">A bet needs someone on the other side. They scan your code or tap your link, pick a username, and they&apos;re in.</p>
              <Link href="/invite" className="chip mt-4 text-ink" data-invite-entry>
                <QrCodeIcon size={16} aria-hidden />
                Invite a friend
              </Link>
            </div>
          </li>
          <li className="flex gap-4 border-t border-line py-5">
            <span className="num w-3 shrink-0 pt-0.5 text-[13px] text-ink-3" aria-hidden>
              2
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] leading-[1.3] tracking-[-0.01em] text-ink">Call a first bet</h2>
              <p className="mt-1 text-[13px] leading-[1.5] text-ink-3">Pick one, or send a link to a friend</p>
              {ideas.length ? (
                <ul className="mt-4 flex flex-wrap gap-2" aria-label="Ideas">
                  {ideas.map((idea, i) => (
                    <motion.li
                      key={idea.id}
                      // Same initial markup on server and client (the motion preference is only known after
                      // hydration); under reduced motion the 6px rise is instant, so only the fade plays.
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : i * 0.04, y: reduce ? { duration: 0 } : { duration: DUR[3], ease: EASE_OUT, delay: i * 0.04 } }}
                      className="max-w-full"
                      data-template-id={idea.id}
                    >
                      <Link href={templateHref(idea.id)} className="chip max-w-full" aria-label={`${idea.title}. ${idea.reason}`}>
                        <span className="truncate">{idea.title}</span>
                      </Link>
                    </motion.li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-[13px] text-ink-2">Couldn&apos;t load ideas. Type a line instead.</p>
              )}
              <Link href="/new" className="press mt-2 inline-flex h-11 items-center gap-1 text-[13px] text-ink hover:text-ink-2">
                Bet a friend by link
                <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
              </Link>
            </div>
          </li>
          <li className="flex gap-4 border-t border-line py-5">
            <span className="num w-3 shrink-0 pt-0.5 text-[13px] text-ink-3" aria-hidden>
              3
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[17px] leading-[1.3] tracking-[-0.01em] text-ink">Start a group</h2>
              <p className="mt-1 max-w-[40ch] text-[13px] leading-[1.5] text-ink-3">One standings table for the whole crew. Not needed for your first bet.</p>
              <button type="button" onClick={() => setGroupSheet(true)} className="chip mt-4 text-ink">
                Start a group
              </button>
            </div>
          </li>
          <li className="border-t border-line pt-5 text-[13px] leading-[1.5] text-ink-3">No ledgers yet. Your record shows up after your first settled line.</li>
        </ol>
      </div>

      <Sheet open={groupSheet} onClose={() => setGroupSheet(false)} title="Start a group" variant="dialog">
        <form action={createGroupAction} className="space-y-4">
          <label className="block" htmlFor="cold-group-name">
            <span className="text-label font-medium">Group name</span>
            <input
              id="cold-group-name"
              name="name"
              defaultValue={defaultName}
              required
              minLength={2}
              maxLength={40}
              data-autofocus
              className="mt-1.5 h-12 w-full rounded-[10px] border border-line bg-surface-2 px-3.5 text-body outline-none focus:border-ink"
            />
          </label>
          <p className="text-label text-ink-2">Not needed for your first bet. A link works on its own.</p>
          <button className="press h-[52px] w-full rounded-full bg-ink text-body font-medium text-bg">Create group</button>
        </form>
      </Sheet>
    </div>
  );
}
