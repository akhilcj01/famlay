"use client";

import { animate, useInView, useMotionValue, useTransform, motion } from "framer-motion";
import { useEffect, useRef } from "react";

const PRESETS = {
  int: (n: number) => Math.round(n).toString(),
  pct: (n: number) => `${Math.round(n)}%`,
  streak: (n: number) => `W${Math.round(n)}`,
};

/**
 * Counter that ticks up from 0 to `value`. Server components must use `preset`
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
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => fmt(v));
  useEffect(() => {
    if (!inView) return;
    const c = animate(mv, value, { duration, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [inView, value, duration, mv]);
  return (
    <motion.span ref={ref} className={className}>
      {text}
    </motion.span>
  );
}
