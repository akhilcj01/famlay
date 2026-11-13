"use client";

import { useEffect, useState, type RefObject } from "react";
import { breathLevel, levelFromRms, rmsFromBytes, smoothLevel, staticProfile } from "./mic-level";
import { isIosUserAgent } from "./push-platform";

export type LevelSource = "live" | "synthetic" | "static";

/** Sample period for the trace: ~14 updates a second is enough to read speech, and cheap. */
const SAMPLE_MS = 70;

/**
 * Drives the composer's level trace (DIRECTION §3.3, §4.13) while `active` is true.
 *
 * - live: its own getUserMedia({audio}) stream into an AnalyserNode. Every SAMPLE_MS the RMS of the
 *   latest window becomes a 0..1 level that enters the trace on the right and scrolls left, so the
 *   trace goes flat on a pause.
 * - synthetic: no getUserMedia, permission denied, or iOS (a second audio capture there can cut off
 *   Safari's own speech recognition). A slow eased breath, never random jitter.
 * - static: reduced motion. A fixed mid-level arch, no animation.
 *
 * Bars are written straight to the DOM (transform: scaleY) from one rAF loop, so React doesn't
 * re-render at frame rate. Tracks are stopped and the AudioContext closed when listening ends or
 * the component unmounts.
 */
export function useMicLevel(active: boolean, bars: RefObject<(HTMLElement | null)[]>, reduce: boolean): LevelSource {
  const [source, setSource] = useState<LevelSource>(reduce ? "static" : "synthetic");

  useEffect(() => {
    const els = () => bars.current ?? [];
    const paint = (levels: number[]) => {
      els().forEach((el, i) => {
        if (el) el.style.transform = `scaleY(${Math.max(0.12, Math.min(1, levels[i] ?? 0)).toFixed(3)})`;
      });
    };
    const count = () => Math.max(1, els().length);

    if (!active) return;
    if (reduce) {
      setSource("static");
      paint(staticProfile(count()));
      return;
    }

    let raf = 0;
    let stopped = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let buf: Uint8Array<ArrayBuffer> | null = null;
    let last = 0;
    let level = 0;
    const t0 = performance.now();
    const history: number[] = Array.from({ length: count() }, () => 0);

    const frame = (now: number) => {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      if (now - last < SAMPLE_MS) return;
      last = now;
      if (analyser && buf) {
        analyser.getByteTimeDomainData(buf);
        level = smoothLevel(level, levelFromRms(rmsFromBytes(buf)));
        history.push(level);
        history.splice(0, history.length - count());
        paint(history);
      } else {
        const n = count();
        paint(Array.from({ length: n }, (_, i) => breathLevel(now - t0, i, n)));
      }
    };

    const cleanup = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
      ctx = null;
      analyser = null;
    };

    setSource("synthetic");
    raf = requestAnimationFrame(frame);

    const ios = typeof navigator !== "undefined" && isIosUserAgent(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    const AC = typeof window !== "undefined" ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
    if (!ios && AC && typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
        .then((s) => {
          if (stopped) {
            s.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = s;
          ctx = new AC();
          const node = ctx.createAnalyser();
          node.fftSize = 1024; // ~21ms window at 48kHz
          node.smoothingTimeConstant = 0;
          ctx.createMediaStreamSource(s).connect(node);
          buf = new Uint8Array(new ArrayBuffer(node.fftSize));
          analyser = node;
          setSource("live");
        })
        .catch(() => {
          // denied, no device, or insecure context: keep the calm synthetic breath
        });
    }

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      cleanup();
    };
  }, [active, reduce, bars]);

  return source;
}
