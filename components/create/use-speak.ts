"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The app's side of the conversation: read a question aloud with the browser's speechSynthesis.
 * Best effort everywhere. Where the API is missing, blocked (iOS wants speech to begin inside a tap:
 * call `prime()` from the mic's click handler) or silent, `say` still calls `done` so the caller can
 * carry on with the question on screen. The on/off choice is remembered in localStorage.
 */
const KEY = "callit.talkback";

export function useSpeak() {
  const [supported, setSupported] = useState(false);
  const [on, setOnState] = useState(true);
  const onRef = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined");
    try {
      const saved = window.localStorage.getItem(KEY);
      if (saved === "0") {
        onRef.current = false;
        setOnState(false);
      }
    } catch {
      // Private mode or storage off: the default (on) stands.
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // nothing to stop
      }
    };
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // nothing to stop
    }
  }, []);

  const setOn = useCallback(
    (v: boolean) => {
      onRef.current = v;
      setOnState(v);
      if (!v) stop();
      try {
        window.localStorage.setItem(KEY, v ? "1" : "0");
      } catch {
        // not remembered, still applied for this visit
      }
    },
    [stop],
  );

  /** Call inside a user gesture (the mic tap) so later speech is allowed on iOS. Silent. */
  const prime = useCallback(() => {
    if (!onRef.current) return;
    try {
      const u = new window.SpeechSynthesisUtterance(" ");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {
      // no speech here; questions stay on screen only
    }
  }, []);

  /**
   * Say `text`, then call `done` exactly once: when the utterance ends, fails, or never reports back
   * (some browsers drop the end event; a timer sized to the sentence covers that). `spoke` is false
   * when nothing could be said.
   */
  const say = useCallback((text: string, done?: (spoke: boolean) => void) => {
    let finished = false;
    const finish = (spoke: boolean) => {
      if (finished) return;
      finished = true;
      if (timer.current) clearTimeout(timer.current);
      done?.(spoke);
    };
    if (!onRef.current || typeof window === "undefined" || !("speechSynthesis" in window)) return finish(false);
    try {
      window.speechSynthesis.cancel();
      const u = new window.SpeechSynthesisUtterance(text);
      u.lang = navigator.language || "en-US";
      u.rate = 1.05;
      u.onend = () => finish(true);
      u.onerror = () => finish(false);
      window.speechSynthesis.speak(u);
      timer.current = setTimeout(() => finish(true), 2500 + text.length * 95);
    } catch {
      finish(false);
    }
  }, []);

  return { supported, on, setOn, prime, say, stop };
}
