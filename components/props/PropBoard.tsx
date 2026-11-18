"use client";

import { useEffect, useMemo, useState } from "react";
import { MidGame, type Live } from "./MidGame";
import { average, propSplits, startLine, type LogGame, type NextGame, type StatLog } from "@/lib/advisor/props";
import { cn } from "@/lib/util";

/**
 * One player's lines, worked out on the spot: pick a stat, a part of the game, move the line, flip
 * over and under, and the hit rates and the game-by-game chart follow. Hit rates come from the
 * player's own games; where the exchange has a price for tonight it is shown next to them, so how
 * often it has happened can be set against what the market is charging.
 */
export type Rung = { line: number; chance: number };
export type Defence = { perGame: number; rank: number; of: number; lately?: { perGame: number; games: number } };
export type BoardData = {
  stats: StatLog[];
  first: string;
  line?: number | null;
  /** Last season's games by stat. */
  before: Partial<Record<string, LogGame[]>>;
  next: NextGame | null;
  /** Part of a game ("1", "1H") to stat to games, from stored play-by-play. */
  parts: Partial<Record<string, Partial<Record<string, LogGame[]>>>>;
  /** Tonight's ladder for a stat, lowest line first. */
  prices: Partial<Record<string, Rung[]>>;
  /** What the next opponent gives up, by stat. */
  defence: Partial<Record<string, Defence>>;
  /** "Minnesota", and who the number is for: "guards", "opponents". */
  defenceOf: { team: string; to: string } | null;
  /** Stat to what similar players did against the next opponent. */
  comps: Partial<Record<string, { games: { name: string; team: string; date: string; home: boolean; value: number; usual: number }[]; got: number; usual: number; beat: number; of: number; from: number; to: number }>>;
  /** Game day to the regular teammates who sat out; a day with an empty list was full strength. */
  absent: Record<string, { team: string[]; opp: string[] }>;
  /** Stored games do not cover the whole season yet: quarter and defence numbers are from recent games. */
  partial: boolean;
  /** Stat to each past game's four quarters, newest first. */
  quarters: Partial<Record<string, number[][]>>;
  /** Regular teammates listed as out, and this player's averages with and without them. */
  without: { name: string; status: string; games: number; avg: Partial<Record<string, { without: number; with: number }>> }[];
  /** The player's game when there is one to follow live, with where it stood when the page was made. */
  live: { path: string; game: string; player: string; first: Live | null } | null;
};

const PARTS = [
  { key: "game", label: "Full game", said: "" },
  { key: "1", label: "Q1", said: " in the 1st quarter" },
  { key: "2", label: "Q2", said: " in the 2nd quarter" },
  { key: "3", label: "Q3", said: " in the 3rd quarter" },
  { key: "4", label: "Q4", said: " in the 4th quarter" },
  { key: "1H", label: "1st half", said: " in the 1st half" },
  { key: "2H", label: "2nd half", said: " in the 2nd half" },
];
const NONE: LogGame[] = [];

/** The player's live numbers, asked for again every 15 seconds while the tab is showing and the game is not over. */
function useLive(live: BoardData["live"]): Live | null {
  const [now, setNow] = useState<Live | null>(live?.first ?? null);
  useEffect(() => {
    if (!live || live.first?.state === "post") return;
    let stop = false;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/props/live?path=${encodeURIComponent(live.path)}&game=${live.game}&player=${live.player}`, { cache: "no-store" });
        const j = r.ok ? ((await r.json()) as { line: Live | null }) : null;
        if (!stop && j?.line) setNow(j.line);
      } catch {
        /* keep the last numbers */
      }
    };
    const id = setInterval(ask, 15_000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [live]);
  return now;
}
const pct = (hit: number, of: number) => Math.round((hit / of) * 100);
const stepFor = (line: number) => (line >= 100 ? 10 : line >= 40 ? 5 : 1);
/** A chance as American odds, with a real minus. */
const american = (p: number) => (p >= 0.5 ? `−${Math.round((p / (1 - p)) * 100)}` : `+${Math.round(((1 - p) / p) * 100)}`);
const tone = (p: number) => (p >= 60 ? "text-yes" : p <= 40 ? "text-no" : "text-ink");

export function PropBoard({ stats, first, line: firstLine, before, next, parts, prices, defence, defenceOf, quarters, without, live, partial, absent, comps }: BoardData) {
  const [opened, setOpened] = useState<string | null>(null);
  const now = useLive(live);
  const [key, setKey] = useState(stats.some((s) => s.key === first) ? first : stats[0].key);
  const stat = stats.find((s) => s.key === key) ?? stats[0];
  const [part, setPart] = useState("game");
  // Each stat and part of the game remembers its own line.
  const [lines, setLines] = useState<Record<string, number>>(firstLine != null ? { [`${key}:game`]: firstLine } : {});
  const [under, setUnder] = useState(false);
  const [count, setCount] = useState<number>(10);

  const offered = PARTS.filter((p) => p.key === "game" || (parts[p.key]?.[stat.key]?.length ?? 0) > 0);
  const at = offered.find((p) => p.key === part) ?? PARTS[0];
  const whole = at.key === "game";
  const games = whole ? stat.games : (parts[at.key]?.[stat.key] ?? NONE);
  const slot = `${stat.key}:${at.key}`;
  const line = lines[slot] ?? startLine(games);
  const setLine = (n: number) => setLines((l) => ({ ...l, [slot]: Math.max(0.5, Math.min(999.5, n)) }));
  const prior = whole ? (before[stat.key] ?? NONE) : NONE;

  const splits = useMemo(() => propSplits(games, line, under, next, prior), [games, line, under, next, prior]);
  const shown = useMemo(() => games.slice(0, count).reverse(), [games, count]);
  const top = Math.max(line, ...shown.map((g) => g.value), 1) * 1.12;
  const did = (g: LogGame) => (under ? g.value < line : g.value > line);
  const lead = splits.find((s) => s.label === "Last 10") ?? splits.find((s) => s.label === "This season") ?? splits[0];
  const mins = games.map((g) => g.minutes).filter((m): m is number => m != null);
  const step = stepFor(line);
  const ladder = whole ? (prices[stat.key] ?? []) : [];
  const priced = ladder.find((r) => r.line === line);
  const market = priced ? (under ? 1 - priced.chance : priced.chance) : null;
  const allowed = whole ? defence[stat.key] : undefined;
  const what = `${stat.label.toLowerCase()}${at.said}`;

  return (
    <div>
      <div className="scroll-row -mx-4 flex gap-2 px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0" role="tablist" aria-label="Stat">
        {stats.map((s) => (
          <button key={s.key} type="button" role="tab" aria-selected={s.key === stat.key} onClick={() => setKey(s.key)} className={cn("press h-11 shrink-0 rounded-full border px-4 text-[15px]", s.key === stat.key ? "border-ink bg-ink font-medium text-bg" : "border-line text-ink-2")}>
            {s.label}
          </button>
        ))}
      </div>
      {offered.length > 1 && (
        <div className="scroll-row -mx-4 mt-2 flex gap-1 px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0" role="group" aria-label="Part of the game">
          {offered.map((p) => (
            <button key={p.key} type="button" aria-pressed={p.key === at.key} onClick={() => setPart(p.key)} className={cn("press h-11 shrink-0 rounded-full px-3 text-[13px]", p.key === at.key ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
              {p.label}
            </button>
          ))}
        </div>
      )}

      {games.length === 0 || !lead ? (
        <p className="mt-6 text-[15px] text-ink-2">No games to count for this yet.</p>
      ) : (
        <>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="flex h-11 rounded-full border border-line p-[3px]" role="group" aria-label="Over or under">
              {[false, true].map((u) => (
                <button key={String(u)} type="button" aria-pressed={under === u} onClick={() => setUnder(u)} className={cn("press rounded-full px-4 text-[15px]", under === u ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
                  {u ? "Under" : "Over"}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="Line">
              <button type="button" onClick={() => setLine(line - step)} aria-label={`Lower the line by ${step}`} className="press grid h-11 w-11 place-items-center rounded-full border border-line text-[20px] text-ink-2">
                {"−"}
              </button>
              <output className="min-w-[72px] text-center font-score text-[24px] leading-none tabular-nums text-ink" aria-live="polite">
                {line}
              </output>
              <button type="button" onClick={() => setLine(line + step)} aria-label={`Raise the line by ${step}`} className="press grid h-11 w-11 place-items-center rounded-full border border-line text-[20px] text-ink-2">
                +
              </button>
            </div>
          </div>

          {ladder.length > 0 && (
            <div className="mt-3">
              <p className="text-[13px] text-ink-3">Prices for the next game, from Kalshi. Tap one to set the line.</p>
              <div className="scroll-row -mx-4 mt-1 flex gap-2 px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
                {ladder.map((r) => (
                  <button key={r.line} type="button" aria-pressed={r.line === line} onClick={() => (setLine(r.line), setUnder(false))} className={cn("press flex h-11 shrink-0 items-center gap-2 rounded-[10px] border px-3 text-[13px] tabular-nums", r.line === line ? "border-ink text-ink" : "border-line text-ink-2")}>
                    <span>{Math.ceil(r.line)}+</span>
                    <span className="font-medium text-ink">{Math.round(r.chance * 100)}%</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <p className="mt-5 flex items-baseline gap-3">
            <span className={cn("font-score text-[44px] leading-none tabular-nums", tone(pct(lead.hit, lead.of)))}>{pct(lead.hit, lead.of)}%</span>
            <span className="text-[15px] leading-[1.4] text-ink-2">
              {under ? "Under" : "Over"} {line} {what} in {lead.hit} of {lead.label === "Last 10" ? "the last " : ""}
              {lead.of}
              {lead.label === "Last 10" ? "" : " this season"}
            </span>
          </p>
          {market != null && (
            <p className="mt-2 max-w-[62ch] text-[15px] leading-[1.45] text-ink">
              The market has it at {Math.round(market * 100)}% ({american(market)}).{" "}
              <span className="text-ink-2">
                {pct(lead.hit, lead.of) - Math.round(market * 100) >= 10 ? "It has hit more often lately than that price says." : Math.round(market * 100) - pct(lead.hit, lead.of) >= 10 ? "It has hit less often lately than that price says." : "That is about how often it has been hitting."}
              </span>
            </p>
          )}

          <ul className="mt-4 grid grid-cols-3 gap-2">
            {splits.map((s) => (
              <li key={s.label}>
                <button type="button" aria-expanded={opened === s.label} onClick={() => setOpened(opened === s.label ? null : s.label)} className={cn("press w-full rounded-[10px] border px-3 py-2 text-left", opened === s.label ? "border-ink" : "border-line")}>
                  <span className="block truncate text-[13px] text-ink-3">{s.label === "This season" && !whole && partial ? `Last ${s.of} games` : s.label}</span>
                  <span className={cn("mt-1 block font-score text-[20px] leading-none tabular-nums", tone(pct(s.hit, s.of)))}>{pct(s.hit, s.of)}%</span>
                  <span className="mt-1 block text-[13px] tabular-nums text-ink-2">
                    {s.hit} of {s.of}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!opened && <p className="mt-2 text-[13px] text-ink-3">Tap a box to see the games behind it.</p>}
          {splits
            .filter((s) => s.label === opened)
            .map((s) => (
              <section key={s.label} className="mt-2 rounded-[10px] border border-line px-3 py-1" aria-label={`Games behind ${s.label}`}>
                <ul className="divide-y divide-line">
                  {s.games.slice(0, 20).map((g) => {
                    const out = absent[g.date.slice(0, 10)];
                    return (
                      <li key={g.date} className="py-2">
                        <p className="flex items-baseline justify-between gap-3 text-[15px]">
                          <span className="text-ink">
                            {new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(new Date(g.date))} · {g.home ? "vs" : "at"} {g.opponentAbbr}
                          </span>
                          <span className={cn("shrink-0 tabular-nums", did(g) ? "text-yes" : "text-ink-2")}>
                            {g.value} {stat.label.toLowerCase()}
                            {g.minutes != null ? ` · ${g.minutes} min` : ""}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[13px] leading-[1.4] text-ink-3">
                          {out == null ? "Who played in this game is not stored." : `${out.team.length ? `Teammates out: ${out.team.join(", ")}.` : "His regular teammates all played."} ${out.opp.length ? `${g.opponentAbbr} without: ${out.opp.join(", ")}.` : `${g.opponentAbbr} at full strength.`}`}
                        </p>
                      </li>
                    );
                  })}
                </ul>
                {s.games.length > 20 && <p className="py-2 text-[13px] text-ink-3">Showing the latest 20 of {s.games.length}.</p>}
              </section>
            ))}
          {allowed &&
            defenceOf &&
            (() => {
              // Said so it cannot be read backwards: how many teams give up fewer, or more, than this one.
              const fewer = allowed.rank - 1;
              const more = allowed.of - allowed.rank;
              const kind = allowed.rank <= allowed.of / 3 ? "Tough matchup" : allowed.rank > (allowed.of * 2) / 3 ? "Good matchup" : "Middling matchup";
              const count = (n: number, word: string) => (n === 0 ? `No team allows ${word}` : `Only ${n} of the other ${allowed.of - 1} teams allow ${word}`);
              return (
                <p className="mt-3 max-w-[62ch] text-[15px] leading-[1.45] text-ink-2">
                  <span className="text-ink">{kind}.</span> {defenceOf.to === "opponents" ? "Opponents" : `Opposing ${defenceOf.to}`} combine for {allowed.perGame} {stat.label.toLowerCase()} a game against the {defenceOf.team}. {fewer <= more ? count(fewer, "fewer") : count(more, "more")}
                  {partial ? ", over recent games" : ""}.
                  {allowed.lately && Math.abs(allowed.lately.perGame - allowed.perGame) >= Math.max(0.5, allowed.perGame * 0.05)
                    ? ` Lately that has been ${allowed.lately.perGame > allowed.perGame ? "higher" : "lower"}: ${allowed.lately.perGame} a game over their last ${allowed.lately.games}.`
                    : allowed.lately
                      ? ` Their last ${allowed.lately.games} games look the same: ${allowed.lately.perGame}.`
                      : ""}
                </p>
              );
            })()}
          {whole &&
            without
              .filter((w) => w.avg[stat.key])
              .map((w) => (
                <p key={w.name} className="mt-2 max-w-[62ch] text-[15px] leading-[1.45] text-ink-2">
                  <span className="text-ink">
                    {w.name} is {w.status}.
                  </span>{" "}
                  Without him: {w.avg[stat.key]!.without} {stat.label.toLowerCase()} a game over {w.games} games, against {w.avg[stat.key]!.with} with him.
                </p>
              ))}

          {whole &&
            comps[stat.key] &&
            defenceOf &&
            (() => {
              const c = comps[stat.key]!;
              const cleared = c.games.filter((g) => (under ? g.value < line : g.value > line)).length;
              const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(new Date(iso));
              return (
                <section className="mt-6 border-t border-line pt-4" aria-label="Similar players against this team">
                  <h2 className="text-[15px] font-medium text-ink">Similar players against the {defenceOf.team}</h2>
                  <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">
                    {defenceOf.to === "opponents" ? "Players" : defenceOf.to[0].toUpperCase() + defenceOf.to.slice(1)} who average {c.from} to {c.to} {stat.label.toLowerCase()}, like him.
                  </p>
                  <p className="mt-3 flex items-baseline gap-3">
                    <span className={cn("font-score text-[36px] leading-none tabular-nums", c.got > c.usual * 1.05 ? "text-yes" : c.got < c.usual * 0.95 ? "text-no" : "text-ink")}>{c.got}</span>
                    <span className="max-w-[46ch] text-[15px] leading-[1.4] text-ink-2">
                      is what they averaged against this team, against {c.usual} usually. {c.beat} of {c.of} beat their own average, and {cleared} of {c.games.length} went {under ? "under" : "over"} {line}.
                    </span>
                  </p>
                  <ul className="mt-3 divide-y divide-line border-y border-line">
                    {c.games.slice(0, 12).map((g) => (
                      <li key={g.name + g.date} className="flex items-baseline justify-between gap-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] text-ink">
                            {g.name} <span className="text-ink-3">{g.team}</span>
                          </span>
                          <span className="block text-[13px] text-ink-3">
                            {day(g.date)} · usually {g.usual}
                          </span>
                        </span>
                        <span className={cn("shrink-0 font-score text-[20px] leading-none tabular-nums", g.value > g.usual ? "text-yes" : "text-ink-2")}>{g.value}</span>
                      </li>
                    ))}
                  </ul>
                  {c.games.length > 12 && <p className="mt-2 text-[13px] text-ink-3">Showing the latest 12 of {c.games.length}.</p>}
                  {c.of < 5 && <p className="mt-2 text-[13px] text-ink-3">Only {c.of} such games, so treat this as a hint.</p>}
                </section>
              );
            })()}

          {whole && (quarters[stat.key]?.length ?? 0) >= 3 && <MidGame stat={stat.key} label={stat.label} line={line} under={under} quarters={quarters[stat.key]!} live={now} />}

          <section className="mt-6" aria-label="Game by game">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] text-ink-3">Game by game, oldest to newest</h2>
              {games.length > 10 && (
                <div className="flex gap-1">
                  {[10, 20].map((n) => (
                    <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={cn("h-11 px-2 text-[13px]", count === n ? "text-ink" : "text-ink-3")}>
                      Last {n}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="relative mt-2 h-[168px]" role="img" aria-label={`${what} in the last ${shown.length} games against a line of ${line}: ${shown.map((g) => g.value).join(", ")}`}>
              <div className="absolute inset-x-0 border-t border-dashed border-ink-3" style={{ bottom: `${(line / top) * 100}%` }} aria-hidden>
                <span className="absolute -top-[9px] right-0 bg-bg pl-1 text-[11px] tabular-nums text-ink-2">{line}</span>
              </div>
              <div className="flex h-full items-end gap-[3px] pr-8">
                {shown.map((g) => (
                  <div key={g.date} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                    {shown.length <= 12 && <span className="mb-1 text-center text-[11px] tabular-nums text-ink-2">{g.value}</span>}
                    <div className={cn("rounded-t-[3px]", did(g) ? "bg-yes" : "bg-line-strong")} style={{ height: `${Math.max((g.value / top) * 100, 1.5)}%` }} />
                  </div>
                ))}
              </div>
            </div>
            {shown.length <= 12 && (
              <div className="mt-1 flex gap-[3px] pr-8" aria-hidden>
                {shown.map((g) => (
                  <span key={g.date} className="min-w-0 flex-1 overflow-hidden whitespace-nowrap text-center text-[10px] leading-[1.25] text-ink-3">
                    {g.home ? "vs" : "at"}
                    <br />
                    <span className="text-ink-2">{g.opponentAbbr.slice(0, 4)}</span>
                  </span>
                ))}
              </div>
            )}
          </section>

          <dl className="mt-5 grid grid-cols-3 gap-2 border-y border-line py-3 text-[13px]">
            {[
              [whole ? "Season average" : "Average", average(games)],
              ["Last 5 average", average(games.slice(0, 5))],
              mins.length ? ["Minutes, last 5", Math.round((mins.slice(0, 5).reduce((a, b) => a + b, 0) / Math.min(5, mins.length)) * 10) / 10] : ["Games", games.length],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-ink-3">{label}</dt>
                <dd className="mt-1 font-score text-[20px] leading-none tabular-nums text-ink">{value ?? "−"}</dd>
              </div>
            ))}
          </dl>
          {games.length < 8 && <p className="mt-3 text-[13px] leading-[1.45] text-ink-2">Only {games.length} games to count, so every rate here is a small sample.</p>}
          {!whole && partial && <p className="mt-3 text-[13px] leading-[1.45] text-ink-2">Quarter numbers are still loading for earlier games, so this is his most recent {games.length}, not the whole season.</p>}
        </>
      )}
    </div>
  );
}
