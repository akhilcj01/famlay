import { hasMovement } from "@/lib/market-view";
import { cn } from "@/lib/util";

/**
 * Price history line: 1.5px ink-3 stroke, end dot colored by direction, no axes, no fill.
 * Renders nothing when there's no real history to draw. One per screen at most (the lead market).
 */
export function Sparkline({ values, height = 48, className, label }: { values: number[]; height?: number; className?: string; label?: string }) {
  if (!hasMovement(values)) return null;
  const w = 100;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = Math.max(0.01, (hi - lo) * 0.12);
  const y = (v: number) => height - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * height;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, y(v)] as const);
  const d = pts.map(([x, yy], i) => `${i ? "L" : "M"}${x.toFixed(2)},${yy.toFixed(2)}`).join(" ");
  const last = values[values.length - 1];
  const dir = last > values[0] + 1e-6 ? "var(--color-yes)" : last < values[0] - 1e-6 ? "var(--color-no)" : "var(--color-flat)";
  const [lx, ly] = pts[pts.length - 1];
  return (
    <div className={cn("relative", className)} style={{ height }}>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" role="img" aria-label={label ?? "Price history"}>
        <path d={d} fill="none" stroke="var(--color-ink-3)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {/* end dot in HTML so it stays round under preserveAspectRatio="none" */}
      <span className="absolute h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${lx}%`, top: `${(ly / height) * 100}%`, backgroundColor: dir }} aria-hidden />
    </div>
  );
}
