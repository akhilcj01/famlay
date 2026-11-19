import { american } from "@/lib/books/odds";
import type { ReasonedLeg } from "@/lib/advisor/build-parlay";

const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

/**
 * Picks or a parlay's legs, each with its chance, its price and why it is there (his record, what the
 * opponent gives up, who is out, the market against Fam). The same rows in the parlay builder and in
 * Fam's answers, so a pick reads the same wherever it is shown.
 */
export function LegList({ legs, className }: { legs: ReasonedLeg[]; className?: string }) {
  return (
    <ol className={`divide-y divide-line ${className ?? ""}`}>
      {legs.map((l, k) => (
        <li key={`${l.title}:${k}`} className="py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-ink">{l.title}</p>
              <p className="text-[13px] text-ink-3">
                {l.league} · {l.game}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className="text-[15px] text-ink">{pct(l.chance)}</p>
              {l.price != null && (
                <p className="text-[13px] text-ink-3">
                  {american(l.price)}
                  {l.book ? ` · ${l.book}` : ""}
                </p>
              )}
            </div>
          </div>
          {l.pick && <p className="mt-2 text-[13px] leading-[1.45] text-ink">{l.pick}</p>}
          <ul className="mt-2 space-y-1 text-[13px] leading-[1.45] text-ink-2">
            {l.why.map((w) => (
              <li key={w} className="flex gap-2">
                <span aria-hidden className="text-ink-3">
                  ·
                </span>
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
