import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react/ssr";
import { fmtImplied } from "@/lib/market-view";
import type { LineMove, LineSide } from "@/lib/line-history";
import { cn } from "@/lib/util";
import { Monogram } from "./Monogram";

export type SideRoster = { id: string; label: string; prob: number; people: { id: string; username: string; amount: string | null }[] };

/**
 * The desktop pick slip when nothing is selected (§4.7, §4.14): who's on each side of the lead
 * market, then the line's history (opening vs now, and each real price move with its time in mono).
 * Server-rendered and passed into BetBoard. Amounts only reach here for participants (§4.6).
 */
export function SlipIdle({ market, sides, roster, moves }: { market: string | null; sides: LineSide[]; roster: SideRoster[]; moves: (LineMove & { when: string })[] }) {
  return (
    <div className="mt-5 space-y-5">
      <section aria-labelledby="idle-sides">
        <h3 id="idle-sides" className="text-label font-semibold">
          Who&apos;s on each side
        </h3>
        {market && <p className="text-micro text-ink-3">{market}</p>}
        <ul className="mt-2 divide-y divide-line rounded-[10px] bg-surface-2">
          {roster.map((s) => (
            <li key={s.id} className="px-3 py-2.5">
              <p className="flex items-baseline justify-between gap-3">
                <span className="truncate text-label font-semibold">{s.label}</span>
                <span className="num-sm text-ink-2">{fmtImplied(s.prob)}</span>
              </p>
              {s.people.length ? (
                <ul className="mt-1.5 space-y-1">
                  {s.people.slice(0, 4).map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-label text-ink-2">
                      <Monogram id={p.id} name={p.username} size={20} />
                      <span className="min-w-0 flex-1 truncate text-ink">{p.username}</span>
                      {p.amount && <span className="num-sm text-ink-2">{p.amount}</span>}
                    </li>
                  ))}
                  {s.people.length > 4 && <li className="num-sm text-ink-3">+{s.people.length - 4} more</li>}
                </ul>
              ) : (
                <p className="mt-1 text-label text-ink-3">Nobody yet</p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="idle-line">
        <h3 id="idle-line" className="text-label font-semibold">
          Line history
        </h3>
        <table className="mt-2 w-full text-label">
          <thead>
            <tr className="text-micro text-ink-3">
              <th className="pb-1 text-left font-medium">Side</th>
              <th className="pb-1 text-right font-medium">Open</th>
              <th className="pb-1 text-right font-medium">Now</th>
            </tr>
          </thead>
          <tbody>
            {sides.map((s) => (
              <tr key={s.id} className="border-t border-line">
                <td className="max-w-0 truncate py-1.5 pr-2">{s.label}</td>
                <td className="num-sm py-1.5 text-right text-ink-2">{s.open}</td>
                <td className={cn("num-sm py-1.5 text-right", s.moved ? "text-ink" : "text-ink-2")}>{s.now}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {moves.length ? (
          <ol className="mt-3 space-y-2" aria-label="Price moves, newest first">
            {moves.map((m) => (
              <li key={m.key} className="text-label">
                <p className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{m.side}</span>
                  <span className="num-sm text-ink-2">{m.from}</span>
                  <span className="sr-only">to</span>
                  <span className="num-sm text-ink">{m.to}</span>
                  <span className={cn("num-sm flex items-center gap-0.5 text-[11px]", m.dir === "up" ? "text-yes" : "text-no")}>
                    {m.dir === "up" ? <ArrowUpIcon size={10} weight="bold" aria-hidden /> : <ArrowDownIcon size={10} weight="bold" aria-hidden />}
                    {m.points}
                    <span className="sr-only">{m.dir === "up" ? " points up" : " points down"}</span>
                  </span>
                </p>
                <p className="text-micro text-ink-3">
                  <span className="num-sm text-[11px]">{m.when}</span>
                  {m.cause && <> · {m.cause}</>}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-label text-ink-3">No moves since the opening line.</p>
        )}
      </section>
    </div>
  );
}
