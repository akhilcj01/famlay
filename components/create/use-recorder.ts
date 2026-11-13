"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Mic capture for browsers without built-in speech recognition: record with MediaRecorder, send the
 * clip to /api/transcribe, hand back the text. Stops itself after 30 seconds.
 */
export function useRecorder({ onText, onError }: { onText: (text: string) => void; onError: (message: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cb = useRef({ onText, onError });
  cb.current = { onText, onError };

  useEffect(() => {
    setSupported(typeof window !== "undefined" && typeof window.MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      rec.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (rec.current?.state === "recording") rec.current.stop();
  }, []);

  const start = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
        if (blob.size < 800) return cb.current.onError("Didn't catch that. Tap the mic and try again.");
        try {
          const fd = new FormData();
          fd.append("audio", blob, `clip.${(r.mimeType || "audio/webm").includes("mp4") ? "mp4" : "webm"}`);
          const res = await fetch("/api/transcribe", { method: "POST", body: fd });
          const j = await res.json().catch(() => null);
          if (!res.ok || !j?.text) return cb.current.onError(j?.error ?? "Couldn't hear that. Type it instead.");
          cb.current.onText(String(j.text).slice(0, 280));
        } catch {
          cb.current.onError("Couldn't hear that. Type it instead.");
        }
      };
      rec.current = r;
      r.start();
      setRecording(true);
      timer.current = setTimeout(stop, 30_000);
    } catch {
      cb.current.onError("Mic is off for Callit. Type it instead.");
    }
  }, [stop]);

  return { supported, recording, start, stop };
}
