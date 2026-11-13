"use client";

import { ArrowRightIcon } from "@phosphor-icons/react";
import Form from "next/form";
import { useEffect, useRef, useState } from "react";
import { SPEECH_ERROR_COPY, useSpeech } from "@/lib/use-speech";
import { ListeningStrip, MicButton } from "../MicButton";

/**
 * Home's line control (§3.2 item 1, §3.3): the same "What's the line today?" field as cold start,
 * compact and full width. Speak or type; submit opens /new and parses right away (?q=…&go=1).
 * The mic keeps its slot when speech isn't supported, so the field never jumps.
 */
export function HomeComposer() {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const speech = useSpeech({ onText: setText });

  useEffect(() => {
    if (speech.error === "denied" || speech.error === "failed") field.current?.focus();
  }, [speech.error]);

  return (
    <div>
      <Form action="/new" className="flex h-14 items-center gap-1 rounded-[14px] border border-line bg-surface-2 pl-4 pr-1.5 transition-colors duration-[var(--dur-1)] focus-within:border-ink">
        <input type="hidden" name="go" value="1" />
        <label htmlFor="home-composer" className="sr-only">
          What&apos;s the line today?
        </label>
        <input
          ref={field}
          id="home-composer"
          name="q"
          value={text}
          onChange={(e) => setText(e.target.value)}
          required
          minLength={3}
          maxLength={280}
          autoComplete="off"
          enterKeyHint="go"
          placeholder={speech.listening ? "Listening…" : "What's the line today?"}
          className="title-md min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-2"
        />
        {speech.listening && <ListeningStrip className="mr-1" />}
        <MicButton supported={speech.supported} listening={speech.listening} onToggle={() => speech.toggle(text)} />
        <button type="submit" className="press grid h-11 w-11 shrink-0 place-items-center rounded-[10px] bg-ink text-bg" aria-label="Get the lines">
          <ArrowRightIcon size={20} weight="bold" aria-hidden />
        </button>
      </Form>
      <div aria-live="polite">{speech.error && !speech.listening && <p className="pt-2 text-label text-ink-2">{SPEECH_ERROR_COPY[speech.error]}</p>}</div>
    </div>
  );
}
