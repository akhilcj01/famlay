"use client";

import { motion } from "framer-motion";

export function StreakFlame({ count, type }: { count: number; type: "W" | "L" | null }) {
  if (!type || count < 2) return null;
  if (type === "L")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-no">
        🧊 <span className="num">L{count}</span>
      </span>
    );
  const flames = Math.min(3, Math.floor(count / 2));
  return (
    <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-gold">
      {Array.from({ length: flames }).map((_, i) => (
        <motion.span
          key={i}
          className="inline-block origin-bottom"
          animate={{ scaleY: [1, 1.18, 0.94, 1.1, 1], rotate: [0, -4, 3, -2, 0] }}
          transition={{ duration: 1.1, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
        >
          🔥
        </motion.span>
      ))}
      <span className="num ml-0.5">W{count}</span>
    </span>
  );
}
