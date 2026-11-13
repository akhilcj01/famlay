"use client";

import { useHydrated } from "@/lib/use-hydrated";
import { motion } from "framer-motion";
import { useId } from "react";

/** Tiny animated odds-history line. `values` are probabilities (0..1), oldest first. */
export function Sparkline({ values, color, className, height = 18 }: { values: number[]; color: string; className?: string; height?: number }) {
  const id = useId();
  const hydrated = useHydrated();
  if (values.length < 2) return <div className={className} style={{ height }} aria-hidden />;
  const w = 100;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(0.02, (hi - lo) * 0.15);
  const y = (v: number) => height - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * height;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, y(v)] as const);
  const d = pts.map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(2)},${yy.toFixed(2)}`).join(" ");
  const area = `${d} L${w},${height} L0,${height} Z`;
  const [lx, ly] = pts[pts.length - 1];
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className={className} style={{ height }} aria-label={`Odds trend ${up ? "up" : "down"}`} role="img">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#${id})`} initial={hydrated ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
      <motion.path
        key={d}
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        initial={hydrated ? { pathLength: 0 } : false}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
      />
      <motion.circle cx={lx} cy={ly} r={1.8} fill={color} animate={{ opacity: [1, 0.35, 1] }} transition={{ duration: 1.6, repeat: Infinity }} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
