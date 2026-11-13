"use client";

import { ArrowRightIcon, LinkIcon, UsersThreeIcon } from "@phosphor-icons/react";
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
 * Cold start (DIRECTION §4.12 B): a signed-in user with no group and no bets. Composer, 3-5
 * time-of-day catalog ideas, and the two standing paths. Typography only, no icons per category.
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
        390: one column (heading, composer, ideas, standing actions).
        1280 (§3.1 / §4.12 B / §4.13): beside the app's nav rail, a 264px column holds the composer and
        the rest holds the heading, a two-column idea grid, the standing actions and one quiet line.
      */}
      <div className="lg:grid lg:grid-cols-[264px_minmax(0,1fr)] lg:items-start lg:gap-x-10">
        <div className="lg:col-start-2 lg:row-start-1">
          <h1 className="title-lg">Start a line</h1>
          <p className="mt-1 text-body text-ink-2">Pick one, or send a link to a friend</p>
        </div>

        <div className="mt-5 lg:sticky lg:top-[72px] lg:col-start-1 lg:row-span-4 lg:row-start-1 lg:mt-0">
          <Form
            action="/new"
            className="flex h-14 items-center gap-1 rounded-[14px] border border-line bg-surface-2 pl-4 pr-1.5 focus-within:border-ink lg:h-auto lg:flex-wrap lg:p-2"
          >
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
              placeholder={speech.listening ? "Listening…" : "What's the line today?"}
              className="title-md min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3 lg:h-11 lg:basis-full lg:px-2 lg:text-[17px]"
            />
            {/* While capturing, the level trace and timer sit inside the field next to Stop; the field itself never resizes. */}
            {speech.listening && <ListeningStrip className="mr-1" />}
            <MicButton supported={speech.supported} listening={speech.listening} onToggle={() => speech.toggle(text)} />
            <button
              type="submit"
              className="press grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-ink text-bg lg:flex lg:w-auto lg:flex-1 lg:items-center lg:justify-center lg:gap-2 lg:text-label lg:font-semibold"
              aria-label="Get the lines"
            >
              <span className="hidden lg:inline" aria-hidden>
                Get the lines
              </span>
              <ArrowRightIcon size={20} weight="bold" aria-hidden className="lg:size-[18px]" />
            </button>
          </Form>
          <p className="hidden pt-2 text-label text-ink-2 lg:block">Type it like you&apos;d text it, or tap the mic.</p>
          <div aria-live="polite">{speech.error && !speech.listening && <p className="pt-2 text-label text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>}</div>
        </div>

        <div className="lg:col-start-2 lg:row-start-2">
          {ideas.length ? (
            <ul className="raised mt-4 divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1 lg:mt-6 lg:grid lg:grid-cols-2 lg:divide-y-0" aria-label="Ideas">
              {ideas.map((idea, i) => (
                <motion.li
                  key={idea.id}
                  // Same initial markup on server and client (the motion preference is only known after
                  // hydration); under reduced motion the 6px rise is instant, so only the fade plays.
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : i * 0.04, y: reduce ? { duration: 0 } : { duration: DUR[3], ease: EASE_OUT, delay: i * 0.04 } }}
                  className="lg:border-line lg:odd:border-r lg:last:odd:col-span-2 lg:last:odd:border-r-0 lg:[&:nth-child(n+3)]:border-t"
                  data-template-id={idea.id}
                >
                  <Link href={templateHref(idea.id)} className="press flex min-h-11 flex-col justify-center p-3 hover:bg-surface-2 lg:h-full lg:px-4 lg:py-3.5" aria-label={`${idea.title}. ${idea.reason}`}>
                    <span className="title-md">{idea.title}</span>
                    <span className="mt-0.5 text-label text-ink-2">{idea.reason}</span>
                  </Link>
                </motion.li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-label text-ink-2 lg:mt-6">Couldn&apos;t load ideas. Type a line instead.</p>
          )}
        </div>

        <div className="mt-4 grid gap-2 lg:col-start-2 lg:row-start-3 lg:grid-cols-2">
          <button
            type="button"
            onClick={() => setGroupSheet(true)}
            className="press flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-line-strong text-body font-semibold hover:bg-surface-2"
          >
            <UsersThreeIcon size={18} aria-hidden />
            Start a group
          </button>
          <Link href="/new" className="press flex h-12 w-full items-center justify-center gap-2 rounded-[10px] border border-line-strong text-body font-semibold hover:bg-surface-2">
            <LinkIcon size={18} aria-hidden />
            Bet a friend by link
          </Link>
        </div>

        <aside className="hidden lg:col-start-2 lg:row-start-4 lg:mt-6 lg:block">
          <p className="text-label text-ink-2">No ledgers yet. Your record shows up after your first settled line.</p>
        </aside>
      </div>

      <Sheet open={groupSheet} onClose={() => setGroupSheet(false)} title="Start a group" variant="dialog">
        <form action={createGroupAction} className="space-y-4">
          <label className="block" htmlFor="cold-group-name">
            <span className="text-label font-semibold">Group name</span>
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
          <button className="press h-[52px] w-full rounded-[10px] bg-ink text-body font-semibold text-bg">Create group</button>
        </form>
      </Sheet>
    </div>
  );
}
