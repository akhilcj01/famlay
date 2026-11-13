/**
 * Pure helpers for the composer's listening strip (DIRECTION §3.3, §4.13): the mic level trace and
 * the elapsed timer. No React, no browser APIs, so they're unit-tested in tests/mic-level.test.ts.
 */

/** Bars in the level trace. Odd, so the synthetic breath has a center. */
export const TRACE_BARS = 7;

/** Elapsed capture time as "0:04", "1:05", "12:00". Negative or non-finite input reads "0:00". */
export function fmtElapsed(ms: number): string {
  const s = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Root mean square of time-domain samples centered on 0 (Float32 -1..1, from AnalyserNode). */
export function rms(samples: ArrayLike<number>): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** Byte time-domain samples (0..255, 128 = silence, from getByteTimeDomainData) to RMS 0..1. */
export function rmsFromBytes(bytes: ArrayLike<number>): number {
  if (!bytes.length) return 0;
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    const v = (bytes[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / bytes.length);
}

/**
 * RMS (0..1) to a display level (0..1) on a dB scale, so a normal speaking voice fills most of the
 * bar and room noise stays near the floor: -54 dBFS and below is 0, -12 dBFS and above is 1.
 */
export function levelFromRms(value: number, floorDb = -54, ceilDb = -12): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const db = 20 * Math.log10(value);
  return Math.min(1, Math.max(0, (db - floorDb) / (ceilDb - floorDb)));
}

/**
 * Light smoothing: rise fast, fall a little slower, so the trace reads speech and goes flat on a
 * pause without flicker. `prev` and `next` are levels 0..1.
 */
export function smoothLevel(prev: number, next: number, attack = 0.7, release = 0.35): number {
  const k = next > prev ? attack : release;
  return prev + (next - prev) * k;
}

/**
 * Calm synthetic level for when the real mic level isn't available (no getUserMedia, denied, iOS):
 * a slow eased breath (2.4s period), never random. Each bar is phase-shifted from the center so
 * the trace swells and settles as one shape. Returns 0.18..0.62.
 */
export function breathLevel(tMs: number, bar: number, bars = TRACE_BARS, periodMs = 2400): number {
  const center = (bars - 1) / 2;
  const offset = Math.abs(bar - center) / Math.max(1, center); // 0 at center, 1 at the edges
  const phase = ((tMs / periodMs) * 2 * Math.PI) - offset * 0.9;
  const eased = (1 - Math.cos(phase)) / 2; // 0..1, eased in and out
  const shape = 1 - offset * 0.45; // edges stay lower than the center
  return 0.18 + 0.44 * eased * shape;
}

/** Static mid-level profile for reduced motion: a gentle arch, no movement. */
export function staticProfile(bars = TRACE_BARS): number[] {
  const center = (bars - 1) / 2;
  return Array.from({ length: bars }, (_, i) => 0.5 - (Math.abs(i - center) / Math.max(1, center)) * 0.2);
}
