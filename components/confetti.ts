"use client";

import confetti from "canvas-confetti";

export function winConfetti() {
  const colors = ["#19d3c5", "#ffffff", "#ffc940", "#8ff0e8"];
  const end = Date.now() + 900;
  const base = { colors, disableForReducedMotion: true };
  confetti({ ...base, particleCount: 90, spread: 80, startVelocity: 45, origin: { y: 0.65 } });
  (function frame() {
    confetti({ ...base, particleCount: 4, angle: 60, spread: 55, origin: { x: 0, y: 0.7 } });
    confetti({ ...base, particleCount: 4, angle: 120, spread: 55, origin: { x: 1, y: 0.7 } });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}

const PREFIX = "callit:celebrated:";

/**
 * Claim a one-time celebration. Returns true the first time a key is seen on this device and
 * false on every later call (reloads, revisits, back/forward). Keys should identify the event
 * and the viewer, e.g. `win:<userId>:<betId>:<settledAt>` or `badge:<userId>:<badgeId>`.
 * If storage is unavailable (private mode), falls back to once per page session.
 */
const sessionSeen = new Set<string>();
export function claimCelebration(key: string): boolean {
  const k = PREFIX + key;
  if (sessionSeen.has(k)) return false;
  sessionSeen.add(k);
  try {
    if (localStorage.getItem(k)) return false;
    localStorage.setItem(k, String(Date.now()));
  } catch {
    /* storage blocked: the in-memory set still prevents repeats this session */
  }
  return true;
}

/** The single, short win burst from DIRECTION.md §2.5: 24 particles in yes / ink / gold. */
export function resultBurst() {
  confetti({
    particleCount: 24,
    spread: 60,
    startVelocity: 32,
    ticks: 120,
    gravity: 1.1,
    scalar: 0.8,
    origin: { y: 0.35 },
    colors: ["#19d3c5", "#f2f4f7", "#f2b544"],
    disableForReducedMotion: true,
  });
}
