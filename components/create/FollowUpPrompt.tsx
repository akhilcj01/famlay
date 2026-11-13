"use client";

import { ArrowUpIcon, MicrophoneIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { FollowUpPromptProps } from "./types";

/** An inline question from the parser ("How tall is TJ?"): suggestion pills, a text field, a small mic. */
export function FollowUpPrompt({ followUp, suggestions, onAnswer, onMic, busy }: FollowUpPromptProps) {
  const [text, setText] = useState("");
  const submit = (t: string) => {
    if (!t.trim() || busy) return;
    onAnswer?.(t.trim());
    setText("");
  };
  return (
    <div className="rounded-[14px] border border-line-strong bg-surface-2 p-3" role="group" aria-label="Follow-up question">
      <p className="px-1 text-[14px] text-ink">{followUp.question}</p>
      {!!suggestions?.length && (
        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} type="button" className="chip bg-surface-1" disabled={busy} onClick={() => submit(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
                    placeholder="Or type it"
          aria-label={followUp.question}
          className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-1 px-4 text-[14px] outline-none placeholder:text-ink-3 focus:border-line-strong"
        />
        {onMic && (
          <button type="button" onClick={onMic} aria-label="Answer by voice" className="press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-1 text-ink hover:bg-surface-3">
            <MicrophoneIcon size={18} />
          </button>
        )}
        <button type="submit" aria-label="Send answer" disabled={busy || !text.trim()} className="press grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-bg disabled:opacity-30">
          <ArrowUpIcon size={18} />
        </button>
      </form>
    </div>
  );
}
