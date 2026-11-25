import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { BooksGate } from "@/components/lines/BooksGate";
import { PropBoard } from "@/components/props/PropBoard";
import { liveLine, nextGameExtras, playerExtras, resolvePlayer, seasonStored, tonightBoard, tonightStats, TONIGHT_LEAGUES } from "@/lib/advisor/prop-page";
import { exactScope, matcher, slotsByDay } from "@/lib/advisor/slate-scope";
import { STAT_CHIPS, mainStat, previousSeason, statsIn, type LogGame, type NextGame } from "@/lib/advisor/props";
import { GAMBLING_HELP } from "@/lib/age";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/ratelimit";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { topUpBoxScores } from "@/lib/sports/box-store";
import { depthOf, refreshDepth } from "@/lib/sports/roster-store";
import { nextGameFor } from "@/lib/sports/feed";
import { playerLog } from "@/lib/sports/players";
import { cn } from "@/lib/util";

export const dynamic = "force-dynamic";
export const metadata = { title: "Player props" };
// Room for the background top-up of stored games after the page has been sent.
export const maxDuration = 60;

const STARTERS = ["Damian Lillard", "Luka Doncic", "Nikola Jokic", "Victor Wembanyama", "Patrick Mahomes", "Josh Allen", "Saquon Barkley", "Ja'Marr Chase", "Connor McDavid", "Erling Haaland", "Shohei Ohtani"];
const LEAGUE_NAME: Record<string, string> = { nba: "NBA", nfl: "NFL" };
const CHIP = new Map(STAT_CHIPS as [string, string][]);
const dayOf = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" }).format(new Date(iso));
const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Player props. With no player chosen: the next slate's props that have a price, each with how
 * often it has hit lately. With one: every stat, any line, full game or any quarter or half, hit
 * rates, the price where there is one, and what the next opponent gives up. Stats come from stored
 * box scores and game logs, prices from the exchange's public data; nothing here costs anything to
 * read, and no bet is placed.
 */
export default async function Props({ searchParams }: { searchParams: Promise<{ p?: string; stat?: string; line?: string; lg?: string; t?: string; w?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/props");
  const access = await booksAccessOf(user.id);
  if (access !== "yes") return <BooksGate title="Player props" access={access} />;
  const q = await searchParams;
  const said = (q.p ?? "").trim().slice(0, 60);
  // Last night's games are stored after this page has been sent, so nobody waits on them.
  // Depth charts too, the first time: the afternoon job keeps them fresh after that.
  after(async () => {
    await topUpBoxScores(prisma, 30_000);
    for (const league of ["nba", "nfl"]) if (!(await depthOf(prisma, league))) await refreshDepth(prisma, league);
  });

  let body: React.ReactNode;
  if (said) {
    // Each search can reach the scores feed, so one person cannot hammer it.
    const allowed = (await rateLimit(`props:${user.id}`, 30, 60_000)).ok;
    const player = allowed ? await resolvePlayer(said) : null;
    const json = player ? await playerLog(player) : null;
    const stats = json ? statsIn(json) : [];
    if (!allowed) body = <Note>That is a lot of searches in a minute. Give it a moment and try again.</Note>;
    else if (!player) body = <Note>No active player found for "{said}". Check the spelling, or try the full name.</Note>;
    else if (!stats.length) body = <Note>{player.name} has no games in this season's log yet, so there is nothing to count.</Note>;
    else {
      const year = previousSeason(json);
      const [old, match] = await Promise.all([year ? playerLog(player, Date.now(), year) : null, player.team ? nextGameFor(player.team).catch(() => null) : null]);
      const before: Partial<Record<string, LogGame[]>> = Object.fromEntries((old ? statsIn(old) : []).map((s) => [s.key, s.games]));
      const g = match?.game ?? null;
      const atHome = g ? g.home.name === player.team : false;
      const other = g ? (atHome ? g.away : g.home) : null;
      // The feed gives a placeholder date for a game whose time is not set yet: then no day is shown.
      const dated = g ? Date.parse(g.start) > Date.now() - 86_400_000 : false;
      const next: NextGame | null = g && other ? { opponent: other.name, opponentAbbr: other.abbr, home: atHome, day: dated ? dayOf(g.start) : "", ...(await nextGameExtras(g, atHome).catch(() => ({}))) } : null;
      const follow = g && BOX_LEAGUES[player.league] ? { path: g.league, id: g.id } : null;
      const [extras, first] = await Promise.all([playerExtras(player, stats, next, follow), follow && g?.state === "in" ? liveLine(follow.path, follow.id, player.id).catch(() => null) : null]);
      const line = Number.parseFloat(q.line ?? "");
      body = (
        <section className="mt-6" aria-label={player.name}>
          <h2 className="text-[20px] font-medium leading-tight tracking-[-0.01em] text-ink">{player.name}</h2>
          <p className="mt-1 text-[13px] leading-[1.45] text-ink-2">
            {[player.position, player.team].filter(Boolean).join(" · ")}
            {next ? ` · Next: ${next.home ? "home against" : "at"} ${next.opponent}${next.day ? `, ${next.day}` : ""}${next.tag ? ` (${next.tag})` : ""}` : ""}
          </p>
          <div className="mt-4">
            <PropBoard key={player.id} stats={stats} first={stats.some((s) => s.key === q.stat) ? q.stat! : mainStat(player.position, stats)} line={Number.isFinite(line) && line > 0 && line < 1000 ? line : null} before={before} next={next} {...extras} live={follow ? { path: follow.path, game: follow.id, player: player.id, first } : null} />
          </div>
          <p className="mt-4 max-w-[62ch] text-[13px] leading-[1.45] text-ink-3">
            A hit rate is how often it has happened, not the chance it happens next: the market already knows these numbers.{" "}
            <Link href="/advisor" className="text-ink-2 underline underline-offset-2">
              Ask Fam
            </Link>{" "}
            for a read on it.
          </p>
        </section>
      );
    }
  } else {
    const league = TONIGHT_LEAGUES.includes(q.lg ?? "") ? q.lg! : "nba";
    const offered = tonightStats(league);
    const stat = offered.includes(q.t ?? "") ? q.t! : offered[0];
    const [all, stored, tz] = await Promise.all([tonightBoard(league, stat, undefined, undefined, 400).catch(() => []), seasonStored(league), tzOf(user.id)]);
    const label = (CHIP.get(stat) ?? stat).toLowerCase();
    // When: the start times these lines' games have, and the ones picked (none is any time).
    const days = slotsByDay(all.flatMap((r) => (r.start ? [{ start: r.start, game: r.game }] : [])), tz);
    const offeredTimes = new Set(days.flatMap((d) => d.slots.map((x) => x.at)));
    const picked = (q.w ?? "").split(",").filter((x) => offeredTimes.has(x)).slice(0, 24);
    const wanted = matcher(picked.length ? exactScope(picked) : null, [], tz);
    const rows = (picked.length ? all.filter((r) => r.start && wanted(r.start)) : all).slice(0, 40);
    const href = (o: { t?: string; w?: string[] }) => {
      const w = o.w ?? picked;
      return `/props?lg=${league}&t=${o.t ?? stat}${w.length ? `&w=${w.join(",")}` : ""}`;
    };
    const toggle = (at: string) => href({ w: picked.includes(at) ? picked.filter((x) => x !== at) : [...picked, at].sort() });
    // A game on another day says which ("Thu 8:15 PM"); tonight's is just the time. After midnight still counts as tonight.
    const dayKey = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(t - 4 * 3_600_000));
    const timeOf = (iso: string) => {
      const t = Date.parse(iso);
      const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(new Date(t));
      return dayKey(t) === dayKey(Date.now()) ? time : `${new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(t))} ${time}`;
    };
    body = (
      <section className="mt-6" aria-label="Props with a price">
        <h2 className="text-[17px] font-medium text-ink">Next up, with a price</h2>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">Where a player's last ten games have run furthest ahead of what the market is charging. A reason to look closer, not a pick.</p>
        <div className="mt-3 flex gap-2">
          {TONIGHT_LEAGUES.map((l) => (
            <Link key={l} href={`/props?lg=${l}`} aria-current={l === league ? "true" : undefined} className={cn("flex h-11 items-center rounded-full border px-4 text-[15px]", l === league ? "border-ink bg-ink font-medium text-bg" : "border-line text-ink-2")}>
              {LEAGUE_NAME[l] ?? l}
            </Link>
          ))}
        </div>
        <div className="scroll-row -mx-4 mt-2 flex gap-1 px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
          {offered.map((s) => (
            <Link key={s} href={href({ t: s })} aria-current={s === stat ? "true" : undefined} className={cn("flex h-11 shrink-0 items-center rounded-full px-3 text-[13px]", s === stat ? "bg-surface-3 font-medium text-ink" : "text-ink-3")}>
              {CHIP.get(s) ?? s}
            </Link>
          ))}
        </div>
        {days.length > 0 && (
          <nav className="mt-3" aria-label="When">
            <p className="text-[13px] text-ink-3">When</p>
            <div className="mt-2 space-y-3">
              <Link href={href({ w: [] })} aria-current={picked.length ? undefined : "true"} className={cn("chip", picked.length ? "text-ink-2" : "bg-ink text-bg")}>
                Any time
              </Link>
              {days.map((d) => (
                <div key={d.day}>
                  <p className="mb-1.5 text-[12px] text-ink-3">{d.day}</p>
                  <div className="flex flex-wrap gap-2">
                    {d.slots.map((x) => {
                      const on = picked.includes(x.at);
                      return (
                        <Link key={x.at} href={toggle(x.at)} aria-current={on ? "true" : undefined} aria-label={`${d.day} ${x.time}, ${x.games} ${x.games === 1 ? "game" : "games"}${on ? ", picked" : ""}`} className={cn("chip gap-1.5", on ? "bg-ink text-bg" : "text-ink-2")}>
                          {x.time}
                          <span aria-hidden className={cn("tabular-nums", on ? "text-bg/70" : "text-ink-3")}>
                            {x.games}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </nav>
        )}
        {!stored.complete && (
          <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">
            Still loading this season's games ({stored.days} of {stored.of} days so far), so counts here use the most recent games only. Open a player for their full season.
          </p>
        )}
        {rows.length === 0 ? (
          <Note>
            {picked.length ? `No priced ${label} lines in the games at the times picked. Pick another time, or Any time.` : `No priced ${label} lines for the next ${LEAGUE_NAME[league]} games right now. Search a player above to see their numbers anyway.`}
          </Note>
        ) : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {rows.map((r) => (
              <li key={r.name}>
                <Link href={`/props?p=${encodeURIComponent(r.name)}&stat=${stat}&line=${r.line}`} className="flex min-h-[60px] items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-ink">
                      {r.name} <span className="text-ink-3">{r.team}</span>
                    </span>
                    {r.start && (
                      <span className="block text-[13px] text-ink-3">
                        {r.opp ? `${r.home ? "vs" : "at"} ${r.opp} · ` : ""}
                        {timeOf(r.start)}
                      </span>
                    )}
                    <span className="block text-[13px] tabular-nums text-ink-2">
                      {Math.ceil(r.line)}+ {label} · got there in {r.hit} of his last {r.of} games{stored.complete ? `, ${r.seasonHit} of ${r.seasonOf} this season · averages ${r.average}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block font-score text-[20px] leading-none tabular-nums text-ink">{pct(r.chance)}</span>
                    <span className="mt-1 block text-[11px] text-ink-3">market</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <h2 className="mt-6 text-[13px] text-ink-3">Or start with a player</h2>
        <ul className="mt-2 flex flex-wrap gap-2">
          {STARTERS.map((name) => (
            <li key={name}>
              <Link href={`/props?p=${encodeURIComponent(name)}`} className="chip text-ink-2">
                {name}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div>
      <h1 className="title-lg">Player props</h1>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">Search a player, pick a stat, move the line. See how often it hits, by quarter or full game, before you play it.</p>
      <nav className="mt-4 flex gap-2" aria-label="Lines sections">
        <Link href="/lines" className="flex h-11 items-center rounded-full border border-line px-4 text-[15px] text-ink-2">
          Games
        </Link>
        <Link href="/props" aria-current="page" className="flex h-11 items-center rounded-full border border-ink bg-ink px-4 text-[15px] font-medium text-bg">
          Player props
        </Link>
        <Link href="/props/record" className="flex h-11 items-center rounded-full border border-line px-4 text-[15px] text-ink-2">
          Record
        </Link>
      </nav>
      <form action="/props" className="mt-4 flex items-center gap-2" role="search">
        <input name="p" defaultValue={said} maxLength={60} required minLength={3} enterKeyHint="search" autoComplete="off" autoCapitalize="words" aria-label="Player name" placeholder="Search a player, like Dame or Josh Allen" className="h-11 min-w-0 flex-1 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none" />
        <button className="press h-11 shrink-0 rounded-full bg-ink px-4 text-[15px] font-medium text-bg">Search</button>
      </form>
      {body}
      <p className="mt-6 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
    </div>
  );
}

/** The user's time zone, so start times read on their clock (Eastern when unknown or not a real zone). */
async function tzOf(userId: string): Promise<string> {
  const tz = (await prisma.user.findUnique({ where: { id: userId }, select: { tz: true } }).catch(() => null))?.tz;
  try {
    return tz ? (new Intl.DateTimeFormat("en-US", { timeZone: tz }), tz) : "America/New_York";
  } catch {
    return "America/New_York";
  }
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-6 max-w-[60ch] border-y border-line py-5 text-[15px] leading-[1.5] text-ink-2">{children}</p>;
}
