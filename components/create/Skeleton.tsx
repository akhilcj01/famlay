/** Shimmer pills for a section that hasn't filled yet (opacity only; static under reduced motion). */
export function SkeletonPills({ widths = [88, 64, 112] }: { widths?: number[] }) {
  return (
    <div aria-hidden className="flex gap-2">
      {widths.map((w, i) => (
        <span key={i} className="skeleton h-9 !rounded-full" style={{ width: w, animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}
