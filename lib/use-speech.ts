"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VOICE_TEXT_MAX } from "./voice/types";

/**
 * Browser speech-to-text for the line composer (DIRECTION §3.3), via the Web Speech API
 * (window.SpeechRecognition or the webkit-prefixed one). No audio leaves through Callit; the
 * browser does the recognition.
 *
 * `supported` starts false (server render and first client render match) and flips after mount
 * when the API exists. Callers reserve the mic's slot either way so nothing jumps; typing always works.
 *
 * `onText(full)` gets the base text (what was in the field when capture started) plus the
 * transcript so far, interim words included, so the field fills live as you talk.
 */

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Capture runs until the user stops it. These are safety nets only, far past any real description:
 * the same character bound the server uses, a mic left on for half an hour, and about two minutes
 * of unbroken silence (the browser ends a silent session every several seconds; each is one round).
 */
const MAX_SPOKEN_CHARS = VOICE_TEXT_MAX;
const MAX_SESSION_MS = 30 * 60_000;
const MAX_SILENT_ROUNDS = 15;

export type SpeechError = "denied" | "no-speech" | "failed";

/** Copy for each capture error (§3.3 Listening / Errors). */
export const SPEECH_ERROR_COPY: Record<SpeechError, string> = {
  denied: "Mic is off for Callit. Type it instead.",
  "no-speech": "Didn't catch that. Tap the mic and try again.",
  failed: "Couldn't hear that. Type it instead.",
};

export function useSpeech({ onText }: { onText: (full: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<SpeechError | null>(null);
  const rec = useRef<Recognition | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  useEffect(() => {
    setSupported(recognitionCtor() !== null);
    return () => {
      want.current = false;
      rec.current?.abort();
    };
  }, []);

  // Capture runs until the user stops it. Browsers end a recognition session on their own after a
  // pause (or after about a minute), so while `want` is set we start the next session straight away
  // and keep everything heard so far.
  const want = useRef(false);
  const startedAt = useRef(0);

  const stop = useCallback(() => {
    want.current = false;
    rec.current?.stop();
  }, []);

  const start = useCallback((base = "") => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    rec.current?.abort();
    want.current = true;
    startedAt.current = Date.now();
    let heardAny = false;
    let silentRounds = 0;

    const begin = (prefixText: string) => {
      const r = new Ctor();
      r.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";
      r.interimResults = true;
      r.continuous = true;
      r.maxAlternatives = 1;
      const prefix = prefixText.trim() ? `${prefixText.trim()} ` : "";
      let full = prefixText.trim();
      let heard = false;
      r.onresult = (e) => {
        let said = "";
        for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
        if (said.trim()) {
          heard = true;
          heardAny = true;
        }
        full = (prefix + said.trim()).slice(0, MAX_SPOKEN_CHARS);
        onTextRef.current(full);
      };
      r.onerror = (e) => {
        if (rec.current !== r) return;
        if (e.error === "no-speech" || e.error === "aborted") return; // a pause is not an error; keep listening
        want.current = false;
        setError(e.error === "not-allowed" || e.error === "service-not-allowed" ? "denied" : "failed");
      };
      r.onend = () => {
        if (rec.current !== r) return; // an older, aborted session
        silentRounds = heard ? 0 : silentRounds + 1;
        // Still wanted: carry on in a fresh session. Only a long silence or a forgotten mic ends it.
        if (want.current && silentRounds < MAX_SILENT_ROUNDS && Date.now() - startedAt.current < MAX_SESSION_MS && full.length < MAX_SPOKEN_CHARS) {
          try {
            begin(full);
            return;
          } catch {
            // fall through and finish
          }
        }
        want.current = false;
        rec.current = null;
        setListening(false);
        if (!heardAny) setError((prev) => prev ?? "no-speech");
      };
      rec.current = r;
      r.start();
    };

    setError(null);
    try {
      begin(base);
      setListening(true);
    } catch {
      want.current = false;
      setListening(false);
      setError("failed");
    }
  }, []);

  const toggle = useCallback(
    (base = "") => {
      if (listening) stop();
      else start(base);
    },
    [listening, start, stop],
  );

  return { supported, listening, error, start, stop, toggle, clearError: () => setError(null) };
}
