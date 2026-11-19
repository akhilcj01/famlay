import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react/ssr";
import { fmtImplied } from "@/lib/market-view";
import type { LineMove, LineSide } from "@/lib/line-history";
import { cn } from "@/lib/util";
import { Monogram } from "./Monogram";

export type SideRoster = { id: string; label: string; prob: number; people: { id: string; username: string; amount: string | null }[] };

/**
 * The desktop pick slip when nothing is selected: who's on each side of the lead market, then the
 * line's history (opening vs now, and each real price move with its time). Plain rows inside the
 * slip, no inner boxes. Server-rendered and passed into BetBoard. Amounts only reach here for participants.
 */
export function SlipIdle({ market, sides, roster, moves }: { market: string | null; sides: LineSide[]; roster: SideRoster[]; moves: (LineMove & { when: string })[] }) {
  return (
    <div className="mt-5">
      {/* Who's on each side, once anyone is: before that, the empty roster only repeats the line. */}
      {roster.some((s) => s.people.length > 0) && (
      <section aria-labelledby="idle-sides" className="mb-5 border-t border-line pt-4">
        <h3 id="idle-sides" className="text-[13px] font-normal text-ink-3">
          Who&apos;s on each side
        </h3>
        {market && <p className="mt-0.5 text-[12px] text-ink-3">{market}</p>}
        <ul className="mt-2 space-y-3">
          {roster.map((s) => (
            <li key={s.id}>
              <p className="flex items-baseline justify-between gap-3">
                <span className="truncate text-[15px] text-ink">{s.label}</span>
                <span className="num text-[13px] text-ink-2">{fmtImplied(s.prob)}</span>
              </p>
              {s.people.length ? (
                <ul className="mt-1.5 space-y-1.5">
                  {s.people.slice(0, 4).map((p) => (
                    <li key={p.id} className="flex items-center gap-2 text-[13px] text-ink-2">
                      <Monogram id={p.id} name={p.username} size={20} />
                      <span className="min-w-0 flex-1 truncate">{p.username}</span>
                      {p.amount && <span className="num text-ink-2">{p.amount}</span>}
                    </li>
                  ))}
                  {s.people.length > 4 && <li className="num text-[13px] text-ink-3">+{s.people.length - 4} more</li>}
                </ul>
              ) : (
                <p className="mt-0.5 text-[13px] text-ink-3">Nobody yet</p>
              )}
            </li>
          ))}
        </ul>
      </section>
      )}

      <section aria-labelledby="idle-line" className="border-t border-line pt-4">
        <h3 id="idle-line" className="text-[13px] font-normal text-ink-3">
          Line history
        </h3>
        <table className="mt-1 w-full text-[13px]">
          <thead>
            <tr className="text-[12px] text-ink-3">
              <th className="pb-1 text-left font-normal">Side</th>
              <th className="pb-1 text-right font-normal">Open</th>
              <th className="w-16 pb-1 text-right font-normal">Now</th>
            </tr>
          </thead>
          <tbody>
            {sides.map((s) => (
              <tr key={s.id}>
                <td className="max-w-0 truncate py-1 pr-2 text-ink">{s.label}</td>
                <td className="num py-1 text-right text-ink-3">{s.open}</td>
                <td className={cn("num py-1 text-right", s.moved ? "text-ink" : "text-ink-2")}>{s.now}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {moves.length ? (
          <ol className="mt-3 space-y-2.5" aria-label="Price moves, newest first">
            {moves.map((m) => (
              <li key={m.key} className="text-[13px]">
                <p className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-ink-2">{m.side}</span>
                  <span className="num text-ink-3">{m.from}</span>
                  <span className="sr-only">to</span>
                  <span className="num text-ink">{m.to}</span>
                  <span className={cn("num flex w-8 items-center justify-end gap-0.5 text-[12px]", m.dir === "up" ? "text-yes" : "text-no")}>
                    {m.dir === "up" ? <ArrowUpIcon size={10} aria-hidden /> : <ArrowDownIcon size={10} aria-hidden />}
                    {m.points}
                    <span className="sr-only">{m.dir === "up" ? " points up" : " points down"}</span>
                  </span>
                </p>
                <p className="text-[12px] text-ink-3">
                  <span className="num">{m.when}</span>
                  {m.cause && <> · {m.cause}</>}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-2 text-[13px] text-ink-3">No moves since the opening line.</p>
        )}
      </section>
    </div>
  );
}
