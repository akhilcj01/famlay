"use client";

import { ArrowRightIcon, LinkIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "framer-motion";
import Form from "next/form";
import Link from "next/link";
import { useState } from "react";
import { createGroupAction } from "@/app/actions";
import type { ColdStartIdea } from "@/lib/cold-start";
import { DUR, EASE_OUT } from "@/lib/motion";
import { Sheet } from "./market/Sheet";

const ideaHref = (prompt: string) => `/new?q=${encodeURIComponent(prompt)}&go=1`;

/**
 * Cold start (DIRECTION §4.12 B): a signed-in user with no group and no bets. Composer, 3-5
 * time-of-day catalog ideas, and the two standing paths. Typography only, no icons per category.
 * Tap budget: idea (1) -> "Send to group"/"Post the line" (2) -> "Create group and send" or Copy link (3).
 */
export function ColdStart({ username, ideas }: { username: string; ideas: ColdStartIdea[] }) {
  const reduce = useReducedMotion();
  const [groupSheet, setGroupSheet] = useState(false);
  const defaultName = `${username.slice(0, 31)}'s group`;

  return (
    <div className="bleed-desktop">
      <div className="lg:grid lg:grid-cols-[minmax(0,640px)_280px] lg:justify-center lg:gap-10">
        <div className="min-w-0">
          <h1 className="title-lg">Start a line</h1>
          <p className="mt-1 text-body text-ink-2">Pick one, or send a link to a friend</p>

          <Form action="/new" className="mt-5 flex h-14 items-center gap-2 rounded-[14px] border border-line bg-surface-2 pl-4 pr-1.5 focus-within:border-ink">
            <input type="hidden" name="go" value="1" />
            <label htmlFor="cold-composer" className="sr-only">
              What&apos;s the line today?
            </label>
            <input
              id="cold-composer"
              name="q"
              required
              minLength={3}
              maxLength={280}
              autoComplete="off"
              placeholder="What's the line today?"
              className="title-md min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-3"
            />
            <button type="submit" className="press grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-ink text-bg" aria-label="Get the lines">
              <ArrowRightIcon size={20} weight="bold" />
            </button>
          </Form>

          {ideas.length ? (
            <ul className="raised mt-4 divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1 lg:grid lg:grid-cols-2 lg:divide-y-0" aria-label="Ideas">
              {ideas.map((idea, i) => (
                <motion.li
                  key={idea.id}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: DUR[3], ease: EASE_OUT, delay: reduce ? 0 : i * 0.04 }}
                  className="lg:border-b lg:border-line lg:odd:border-r"
                  data-template-id={idea.id}
                >
                  <Link href={ideaHref(idea.prompt)} className="press flex min-h-11 flex-col justify-center p-3 hover:bg-surface-2" aria-label={`${idea.title}. ${idea.reason}`}>
                    <span className="title-md">{idea.title}</span>
                    <span className="mt-0.5 text-label text-ink-2">{idea.reason}</span>
                  </Link>
                </motion.li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-label text-ink-2">Couldn&apos;t load ideas. Type a line instead.</p>
          )}

          <div className="mt-4 grid gap-2 lg:grid-cols-2">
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
        </div>
        <aside className="hidden lg:block">
          <p className="text-label text-ink-3">No ledgers yet. Your record shows up after your first settled line.</p>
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
