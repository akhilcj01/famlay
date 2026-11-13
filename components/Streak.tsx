import { cn } from "@/lib/util";

/**
 * Typographic streak (§2.4, D8): "W-3" in gold, "L-2" in --no, mono numerals, only at 2+. No flame or
 * ice glyph; the color and the letter carry it, and the label spells it out for screen readers.
 */
export function Streak({ count, type, className }: { count: number; type: "W" | "L" | null; className?: string }) {
  if (!type || count < 2) return null;
  return (
    <span className={cn("num-sm shrink-0", type === "W" ? "text-gold" : "text-no", className)} aria-label={`${count} ${type === "W" ? "wins" : "losses"} in a row`}>
      {type}-{count}
    </span>
  );
}
