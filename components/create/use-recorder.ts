"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VOICE_TEXT_MAX } from "@/lib/voice/types";

/**
 * Mic capture for browsers without built-in speech recognition: record with MediaRecorder, send the
 * clip to /api/transcribe, hand back the text. Runs until the user stops it. Speech is recorded at a
 * low bitrate so a long description still fits the upload; the ten-minute stop is only a safety net.
 */
export function useRecorder({ onText, onError }: { onText: (text: string) => void; onError: (message: string, code?: string) => void }) {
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
      let r: MediaRecorder;
      try {
        r = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      } catch {
        r = new MediaRecorder(stream);
      }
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
          if (!res.ok || !j?.text) return cb.current.onError(j?.error ?? "Couldn't hear that. Type it instead.", j?.code ?? String(res.status));
          cb.current.onText(String(j.text).slice(0, VOICE_TEXT_MAX));
        } catch {
          cb.current.onError("Couldn't hear that. Type it instead.");
        }
      };
      rec.current = r;
      r.start();
      setRecording(true);
      timer.current = setTimeout(stop, 600_000);
    } catch {
      cb.current.onError("Mic is off for Callit. Type it instead.", "denied");
    }
  }, [stop]);

  return { supported, recording, start, stop };
}
