"use client";

import { useState } from "react";
import { restFrom, valueOf } from "@/lib/sports/box-read";
import { cn } from "@/lib/util";

/**
 * A line part-way through a game: what the player has so far, what is still needed, and how often
 * he has got that much from the same point in his other games. While his game is on, the point in
 * the game and the number so far come from the live box score; otherwise they are set by hand, to
 * plan a bet before the half or check one from the couch.
 */
export type Live = { state: "pre" | "in" | "post"; period: number; clock: string; detail: string; left: number; stats: Record<string, number>; minutes: number | null; margin: number };

const POINTS = [
  { period: 1, label: "After Q1" },
  { period: 2, label: "Halftime" },
  { period: 3, label: "After Q3" },
];
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
const pct = (hit: number, of: number) => Math.round((hit / of) * 100);
const tone = (p: number) => (p >= 60 ? "text-yes" : p <= 40 ? "text-no" : "text-ink");

export function MidGame({ stat, label, line, under, quarters, live }: { stat: string; label: string; line: number; under: boolean; quarters: number[][]; live: Live | null }) {
  const on = live?.state === "in" && live.period >= 1 && live.period <= 4;
  const [point, setPoint] = useState(2);
  const [typed, setTyped] = useState<Record<string, number>>({});
  const period = on ? live.period : point;
  const left = on ? live.left : 0;
  const slot = `${stat}:${point}`;
  // By hand, it starts at what he usually has by then.
  const usual = Math.round(avg(quarters.map((q) => q.slice(0, point).reduce((a, b) => a + b, 0))));
  const soFar = on ? (valueOf(live.stats, stat) ?? 0) : (typed[slot] ?? usual);
  const setSoFar = (n: number) => setTyped((t) => ({ ...t, [slot]: Math.max(0, Math.min(999, n)) }));

  const rest = quarters.map((q) => restFrom(q, period, left));
  const need = line - soFar;
  const hit = rest.filter((r) => (under ? r < need : r > need)).length;
  const share = rest.length ? pct(hit, rest.length) : 0;
  const perQuarter = [0, 1, 2, 3].map((i) => avg(quarters.map((q) => q[i])));
  const firstHalf = Math.round((perQuarter[0] + perQuarter[1]) * 10) / 10;
  const secondHalf = Math.round((perQuarter[2] + perQuarter[3]) * 10) / 10;
  const what = label.toLowerCase();
  const done = under ? need <= 0 : need < 0;

  return (
    <section className="mt-6 border-t border-line pt-4" aria-label="Mid-game">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-medium text-ink">Mid-game</h2>
        {on ? (
          <p className="flex items-center gap-2 text-[13px] text-ink-2" aria-live="polite">
            <span className="h-2 w-2 rounded-full bg-yes" aria-hidden />
            Live · {live.detail}
          </p>
        ) : (
          <div className="flex gap-1" role="group" aria-label="Point in the game">
            {POINTS.map((p) => (
              <button key={p.period} type="button" aria-pressed={p.period === point} onClick={() => setPoint(p.period)} className={cn("press h-11 rounded-full px-3 text-[13px]", p.period === point ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-[15px] text-ink-2">
          {on ? "Has" : "If he has"} <span className="font-score text-[24px] leading-none tabular-nums text-ink">{soFar}</span> {what} {on ? "so far" : "by then"}
        </p>
        {!on && (
          <div className="flex items-center gap-1" role="group" aria-label={`${label} so far`}>
            <button type="button" onClick={() => setSoFar(soFar - 1)} aria-label="One fewer so far" className="press grid h-11 w-11 place-items-center rounded-full border border-line text-[20px] text-ink-2">
              {"−"}
            </button>
            <button type="button" onClick={() => setSoFar(soFar + 1)} aria-label="One more so far" className="press grid h-11 w-11 place-items-center rounded-full border border-line text-[20px] text-ink-2">
              +
            </button>
          </div>
        )}
      </div>

      {done ? (
        <p className="mt-3 text-[15px] leading-[1.45] text-ink">{under ? `Already over ${line}, so the under has lost.` : `Already over ${line}.`}</p>
      ) : (
        <p className="mt-3 flex items-baseline gap-3">
          <span className={cn("font-score text-[36px] leading-none tabular-nums", tone(share))}>{share}%</span>
          <span className="max-w-[46ch] text-[15px] leading-[1.4] text-ink-2">
            {under ? `Stays under ${line} with ${Math.floor(need)} or fewer from here.` : `Needs ${Math.ceil(need)} more to clear ${line}.`} He has done that from this point in {hit} of {rest.length} games.
          </span>
        </p>
      )}
      <p className="mt-2 text-[13px] leading-[1.45] text-ink-2">
        From here he averages {avg(rest)} more. By quarter: {perQuarter.map((v, i) => `Q${i + 1} ${v}`).join(" · ")}. First half {firstHalf}, second half {secondHalf}
        {secondHalf > firstHalf * 1.15 ? ": he does more after the break." : firstHalf > secondHalf * 1.15 ? ": he does more before the break." : "."}
      </p>
      {on && (
        <p className="mt-2 text-[13px] leading-[1.45] text-ink-2">
          {live.minutes != null ? `${live.minutes} minutes played. ` : ""}
          {live.margin === 0 ? "Game is tied." : `His team is ${live.margin > 0 ? "up" : "down"} ${Math.abs(live.margin)}.`}
          {Math.abs(live.margin) >= 20 && live.period >= 3 ? " In a blowout the starters often sit late, which cuts into what is left." : ""}
          {(live.stats.fouls ?? 0) >= 4 ? ` He has ${live.stats.fouls} fouls and may sit.` : ""}
        </p>
      )}
      {rest.length < 8 && <p className="mt-2 text-[13px] text-ink-3">Only {rest.length} games to go on, so treat this as a rough guide.</p>}
    </section>
  );
}
