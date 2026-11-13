"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
    return () => rec.current?.abort();
  }, []);

  const stop = useCallback(() => {
    rec.current?.stop();
  }, []);

  const start = useCallback((base = "") => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    rec.current?.abort();
    const r = new Ctor();
    r.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";
    r.interimResults = true;
    r.continuous = false; // the browser ends capture after a pause in speech
    r.maxAlternatives = 1;
    const prefix = base.trim() ? `${base.trim()} ` : "";
    let heard = false;
    r.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      if (said.trim()) heard = true;
      onTextRef.current((prefix + said.trim()).slice(0, 280));
    };
    r.onerror = (e) => {
      if (rec.current !== r) return;
      setError(e.error === "not-allowed" || e.error === "service-not-allowed" ? "denied" : e.error === "no-speech" ? "no-speech" : e.error === "aborted" ? null : "failed");
    };
    r.onend = () => {
      if (rec.current !== r) return; // an older, aborted session
      rec.current = null;
      setListening(false);
      if (!heard) setError((prev) => prev ?? "no-speech");
    };
    rec.current = r;
    setError(null);
    try {
      r.start();
      setListening(true);
    } catch {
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
