/** Tiny static odds-history line. `values` are probabilities (0..1), oldest first. No fill, no loop. */
export function Sparkline({ values, color, className, height = 18 }: { values: number[]; color: string; className?: string; height?: number }) {
  if (values.length < 2) return <div className={className} style={{ height }} aria-hidden />;
  const w = 100;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(0.02, (hi - lo) * 0.15);
  const y = (v: number) => height - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * height;
  const d = values.map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * w).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const up = values[values.length - 1] >= values[0];
  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className={className} style={{ height }} aria-label={`Odds trend ${up ? "up" : "down"}`} role="img">
      <path d={d} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
