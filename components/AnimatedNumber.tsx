"use client";

import { animate, useInView, useMotionValue, useReducedMotion, useTransform, motion } from "framer-motion";
import { useEffect, useRef } from "react";

const PRESETS = {
  int: (n: number) => Math.round(n).toString(),
  pct: (n: number) => `${Math.round(n)}%`,
  streak: (n: number) => `W${Math.round(n)}`,
};

/**
 * Counter that ticks up from 0 to `value` when it scrolls into view. Server components must use `preset`
 * (functions can't cross the server/client boundary); client callers may pass `format`.
 */
export function AnimatedNumber({
  value,
  preset = "int",
  format,
  duration = 1.1,
  className,
}: {
  value: number;
  preset?: keyof typeof PRESETS;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const fmt = format ?? PRESETS[preset];
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  // Start at the real value so server HTML (pre-hydration) shows the number, not "0". After
  // mount, counters that are still off-screen reset to 0 and tick up when scrolled into view;
  // counters already on screen keep their value (no flash back to 0).
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => fmt(v));
  // Reduced motion (§2.5): numbers appear at their final value, no roll.
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) return;
    const r = ref.current?.getBoundingClientRect();
    if (r && (r.top >= window.innerHeight || r.bottom <= 0)) mv.set(0);
  }, [reduce]);
  useEffect(() => {
    if (reduce) {
      mv.set(value);
      return;
    }
    if (!inView) return;
    const c = animate(mv, value, { duration, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [inView, value, duration, mv, reduce]);
  return (
    <motion.span ref={ref} className={className}>
      {text}
    </motion.span>
  );
}
