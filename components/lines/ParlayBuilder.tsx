"use client";

import { useEffect, useState, useTransition } from "react";
import { buildParlayAction, parlayStartsAction } from "@/app/actions";
import type { ParlayKind, ParlayLeague, ReasonedParlay } from "@/lib/advisor/build-parlay";
import { american } from "@/lib/books/odds";
import type { Style } from "@/lib/books/parlay-builder";
import { cn } from "@/lib/util";

/**
 * Build a parlay to order: pick the leagues, game lines or player props, how many legs and how much
 * risk, and every leg comes back with the reasons it is there. Choices are remembered on this device.
 */
const LEAGUES: { key: ParlayLeague; name: string }[] = [
  { key: "nba", name: "NBA" },
  { key: "nfl", name: "NFL" },
  { key: "nhl", name: "NHL" },
  { key: "ncaaf", name: "College football" },
  { key: "ncaab", name: "College basketball" },
  { key: "mlb", name: "MLB" },
  { key: "epl", name: "Premier League" },
];
const KINDS: { key: ParlayKind; name: string }[] = [
  { key: "games", name: "Game lines" },
  { key: "props", name: "Player props" },
  { key: "both", name: "Both" },
];
const STYLES: { key: Style; name: string; hint: string }[] = [
  { key: "safer", name: "Safer", hint: "favourites, each about 60 to 88%" },
  { key: "balanced", name: "Balanced", hint: "each about 42 to 68%" },
  { key: "longshot", name: "Longshot", hint: "underdogs, bigger payout" },
];
const STORE = "famlay:parlay-choices";
type Slot = { at: string; games: number; leagues: string[] };
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
/** The start times grouped by day on this device's clock: "Tonight", "Thursday". Games after midnight still belong to the night before. */
const byDay = (slots: Slot[]): [string, Slot[]][] => {
  const day = (x: Date) => new Date(x.getTime() - 4 * 3_600_000);
  const today = day(new Date()).toDateString();
  const tomorrow = new Date(day(new Date()).getTime() + 86_400_000).toDateString();
  const groups = new Map<string, Slot[]>();
  for (const s of slots) {
    const d = day(new Date(s.at));
    const name = d.toDateString() === today ? (new Date().getHours() >= 16 ? "Tonight" : "Today") : d.toDateString() === tomorrow ? `Tomorrow, ${d.toLocaleDateString(undefined, { weekday: "long" })}` : d.toLocaleDateString(undefined, { weekday: "long" });
    (groups.get(name) ?? groups.set(name, []).get(name)!).push(s);
  }
  return [...groups.entries()];
};
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

export function ParlayBuilder({ defaultLeague }: { defaultLeague?: ParlayLeague | null }) {
  const [leagues, setLeagues] = useState<ParlayLeague[]>(defaultLeague ? [defaultLeague] : ["nba"]);
  const [kind, setKind] = useState<ParlayKind>("games");
  const [legs, setLegs] = useState(3);
  const [style, setStyle] = useState<Style>("balanced");
  const [result, setResult] = useState<ReasonedParlay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // When: the start times on offer for the leagues chosen, and which of them are picked (none is any time).
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [times, setTimes] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  // Legs already shown for the current choices, so "Build another" gives a different parlay.
  const [seen, setSeen] = useState<{ for: string; keys: string[] }>({ for: "", keys: [] });
  const choices = JSON.stringify({ leagues: [...leagues].sort(), kind, legs, style, times: [...times].sort() });
  const again = result != null && seen.for === choices;

  // The last choices on this device, unless the page is one sport's board (then that sport).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as { leagues?: ParlayLeague[]; kind?: ParlayKind; legs?: number; style?: Style } | null;
      if (!saved) return;
      if (!defaultLeague && saved.leagues?.length) setLeagues(saved.leagues.filter((k) => LEAGUES.some((l) => l.key === k)));
      if (saved.kind) setKind(saved.kind);
      if (saved.legs) setLegs(Math.min(6, Math.max(2, saved.legs)));
      if (saved.style) setStyle(saved.style);
    } catch {
      /* nothing saved, or storage is off */
    }
  }, [defaultLeague]);

  // The start times follow the leagues: read again when they change, keeping picked times that still have games.
  const leagueKey = [...leagues].sort().join(",");
  useEffect(() => {
    let live = true;
    // The old times stay up, dimmed, until the new ones are in, so the box does not jump.
    setReading(true);
    const t = setTimeout(async () => {
      const r = await parlayStartsAction(leagueKey.split(",") as ParlayLeague[]).catch(() => null);
      if (!live) return;
      const got = r?.ok ? r.starts : [];
      setSlots(got);
      setReading(false);
      setTimes((cur) => cur.filter((x) => got.some((s) => s.at === x)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [leagueKey]);
  const toggleTime = (at: string) => setTimes((cur) => (cur.includes(at) ? cur.filter((x) => x !== at) : [...cur, at]));

  const toggleLeague = (k: ParlayLeague) => setLeagues((cur) => (cur.includes(k) ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : [...cur, k]));

  const build = () => {
    setError(null);
    try {
      localStorage.setItem(STORE, JSON.stringify({ leagues, kind, legs, style }));
    } catch {
      /* storage is off: the choices just are not remembered */
    }
    const avoid = seen.for === choices ? seen.keys : [];
    start(async () => {
      const r = await buildParlayAction({ leagues, kind, legs, style, avoid, starts: times }).catch(() => null);
      if (!r) return setError("Could not build that one. Try again.");
      if (!r.ok) return setError(r.error);
      setResult(r.parlay);
      const keys = r.parlay.legs.flatMap((l) => (l.key ? [l.key] : []));
      // Every leg was one shown before: the choices are used up, so start the round again from here.
      const allOld = keys.length > 0 && keys.every((k) => avoid.includes(k));
      setSeen({ for: choices, keys: allOld ? keys : [...avoid, ...keys].slice(-120) });
    });
  };

  const propsOnlyLeagues = kind !== "games" && leagues.every((k) => k !== "nba" && k !== "nfl");

  return (
    <section aria-label="Build a parlay" className="mt-5 rounded-[14px] border border-line p-4">
      <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">Build me a parlay</h2>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">Tell it what you want. Every leg comes back with why it is there.</p>

      <fieldset className="mt-4">
        <legend className="text-[13px] text-ink-3">Leagues</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {LEAGUES.map((l) => (
            <button key={l.key} type="button" aria-pressed={leagues.includes(l.key)} onClick={() => toggleLeague(l.key)} className={cn("chip", leagues.includes(l.key) ? "bg-ink text-bg" : "text-ink-2")}>
              {l.name}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-[13px] text-ink-3">What kind</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={() => setKind(k.key)} className={cn("chip", kind === k.key ? "bg-ink text-bg" : "text-ink-2")}>
              {k.name}
            </button>
          ))}
        </div>
        {propsOnlyLeagues && <p className="mt-2 text-[13px] text-ink-3">Player props are NBA and NFL only for now. Add one of those, or switch to game lines.</p>}
      </fieldset>

      <fieldset className="mt-4">
        <legend className="text-[13px] text-ink-3">When</legend>
        {slots === null ? (
          <p className="mt-2 flex min-h-11 items-center text-[13px] text-ink-3">Reading start times…</p>
        ) : slots.length === 0 ? (
          <p className="mt-2 text-[13px] text-ink-3">No games still to start in the next day and a half for {leagues.length > 1 ? "these leagues" : "this league"}.</p>
        ) : (
          <div className={cn("mt-2 space-y-3 transition-opacity duration-150", reading && "pointer-events-none opacity-50")} aria-busy={reading}>
            <button type="button" aria-pressed={times.length === 0} onClick={() => setTimes([])} className={cn("chip", times.length === 0 ? "bg-ink text-bg" : "text-ink-2")}>
              Any time
            </button>
            {byDay(slots).map(([day, list]) => (
              <div key={day}>
                <p className="mb-1.5 text-[12px] text-ink-3">{day}</p>
                <div className="flex flex-wrap gap-2">
                  {list.map((s) => {
                    const on = times.includes(s.at);
                    return (
                      <button
                        key={s.at}
                        type="button"
                        aria-pressed={on}
                        aria-label={`${day} ${timeOf(s.at)}, ${s.games} ${s.games === 1 ? "game" : "games"}${leagues.length > 1 ? `: ${s.leagues.join(", ")}` : ""}`}
                        onClick={() => toggleTime(s.at)}
                        className={cn("chip gap-1.5", on ? "bg-ink text-bg" : "text-ink-2")}
                      >
                        {timeOf(s.at)}
                        <span aria-hidden className={cn("tabular-nums", on ? "text-bg/70" : "text-ink-3")}>
                          {s.games}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </fieldset>

      <div className="mt-4 flex flex-wrap gap-x-8 gap-y-4">
        <fieldset>
          <legend className="text-[13px] text-ink-3">Legs</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {[2, 3, 4, 5, 6].map((n) => (
              <button key={n} type="button" aria-pressed={legs === n} onClick={() => setLegs(n)} className={cn("chip min-w-11 justify-center", legs === n ? "bg-ink text-bg" : "text-ink-2")}>
                {n}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-[13px] text-ink-3">Risk</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {STYLES.map((s) => (
              <button key={s.key} type="button" aria-pressed={style === s.key} onClick={() => setStyle(s.key)} className={cn("chip", style === s.key ? "bg-ink text-bg" : "text-ink-2")}>
                {s.name}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <p className="mt-2 text-[13px] text-ink-3">{STYLES.find((s) => s.key === style)?.hint}</p>

      <button type="button" onClick={build} disabled={busy} className="press mt-4 flex h-11 items-center rounded-full bg-ink px-5 text-[15px] font-medium text-bg disabled:opacity-50">
        {busy ? "Building…" : again ? "Build another" : "Build my parlay"}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-no">
          {error}
        </p>
      )}

      {result && !busy && (
        <div className="mt-5" aria-live="polite">
          {result.legs.length > 0 && (
            <div className="flex items-end justify-between gap-3 border-b border-line pb-3">
              <div>
                <p className="font-score text-[32px] leading-none text-ink">{pct(result.chance)}</p>
                <p className="mt-1 text-[13px] text-ink-3">chance all {result.legs.length} hit</p>
              </div>
              {result.price != null && (
                <div className="text-right">
                  <p className="font-score text-[22px] leading-none text-ink">{american(result.price)}</p>
                  <p className="mt-1 text-[13px] text-ink-3">about, at {result.book}</p>
                </div>
              )}
            </div>
          )}
          <ol className="divide-y divide-line">
            {result.legs.map((l, k) => (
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
          {result.notes.map((n) => (
            <p key={n} className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
              {n}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
