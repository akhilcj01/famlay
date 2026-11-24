import Link from "next/link";
import { redirect } from "next/navigation";
import { BooksGate } from "@/components/lines/BooksGate";
import { LinesBoard, type BoardSection } from "@/components/lines/LinesBoard";
import { ParlayBuilder } from "@/components/lines/ParlayBuilder";
import type { ParlayLeague } from "@/lib/advisor/build-parlay";
import { booksAccessOf, booksOf, getCurrentUser, regionOf } from "@/lib/auth";
import { GAMBLING_HELP } from "@/lib/age";
import { TODAY_LEAGUES, bookSports, booksOn, freeEvents, sportBoard } from "@/lib/books/feed";
import { removePriceAlertAction, removeSlipAction, setBooksAction } from "@/app/actions";
import { legStates, slipLegs, slipMoney, slipWorth } from "@/lib/books/slips";
import { BOOK_NAMES, SPORT_KEYS, american, boardOf, localize, onlyBooks, valuePicks, type BoardEvent } from "@/lib/books/odds";
import { prisma } from "@/lib/db";
import { LEAGUES } from "@/lib/sports/game";
import { cn } from "@/lib/util";

export const dynamic = "force-dynamic";
export const metadata = { title: "Lines" };

/**
 * What the sportsbooks are posting, one sport at a time: every game with the best price on each
 * side, and a slip that works out which book pays most for a parlay of the picks. Nothing is read
 * (or paid for) until a sport is chosen. Prices and links only: no bet is placed from here.
 */
export default async function Lines({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/lines");
  const { s } = await searchParams;
  // Sportsbook prices are for 21 and over: checked from the date of birth, or confirmed once without one.
  const access = await booksAccessOf(user.id);
  if (access !== "yes") return <BooksGate title="Lines" access={access} />;
  const on = booksOn();

  const main = LEAGUES.filter((l) => SPORT_KEYS[l.path]).map((l) => ({ key: SPORT_KEYS[l.path], title: l.name === "College basketball" && /womens/.test(l.path) ? "Women's college basketball" : l.name }));
  const more = on ? (await bookSports()).filter((x) => !main.some((m) => m.key === x.key)).map((x) => ({ key: x.key, title: x.title })) : [];
  const sports = [...main, ...more];
  const chosen = sports.find((x) => x.key === s) ?? null;

  const league = chosen ? `books/${chosen.key}` : null;
  // Prices only from the books this user has. Where none of theirs has a price, the whole board is shown and says so.
  const mine = await booksOf(user.id);
  const read = chosen && on ? await sportBoard(chosen.key) : null;
  const every = read ? boardOf(localize(read.events, await regionOf(user.id))) : [];
  const kept = onlyBooks(every, mine);
  const events = kept.length ? kept : every;
  const noneOfMine = !!mine && every.length > 0 && !kept.length;
  const at = league && events.length ? (read?.at ?? null) : null;
  const exchangeOnly = !!read && !read.full;
  const value = valuePicks(events);
  const alerts = on ? await prisma.priceAlert.findMany({ where: { userId: user.id, OR: [{ firedAt: null }, { firedAt: { gt: new Date(Date.now() - 2 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
  // Slips the user logged, each valued from prices in hand (no odds are bought for this).
  const slipRows = on ? await prisma.slip.findMany({ where: { userId: user.id, OR: [{ status: "OPEN" }, { closedAt: { gt: new Date(Date.now() - 2 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 12 }) : [];
  const slips = await Promise.all(
    slipRows.map(async (s) => {
      const legs = slipLegs(s.legs);
      const states = s.status === "OPEN" ? await legStates(legs, s.createdAt, Date.now(), prisma).catch(() => legs.map(() => ({ state: "open" as const, chance: null }))) : null;
      return { s, legs, states, worth: states ? slipWorth(s.stake, legs, states) : null };
    }),
  );
  // The front of the tab: what is on today in every main sport, from prices that cost nothing to read.
  const today = !chosen ? await todaySections(await regionOf(user.id), mine) : [];
  const asOf = at ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(at) : null;

  return (
    <div>
      <h1 className="title-lg">Lines</h1>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">
        Today's games with the chance and the best price on each side. Tap any to build a parlay and see what it pays.{" "}
        <Link href="/advisor" className="text-ink underline underline-offset-2">
          Ask Fam
        </Link>
      </p>
      <nav className="mt-4 flex gap-2" aria-label="Lines sections">
        <span aria-current="page" className="flex h-11 items-center rounded-full border border-ink bg-ink px-4 text-[15px] font-medium text-bg">
          Games
        </span>
        <Link href="/props" className="flex h-11 items-center rounded-full border border-line px-4 text-[15px] text-ink-2">
          Player props
        </Link>
      </nav>
      {on && (
        <details className="group mt-3">
          <summary className="flex h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-full border border-line px-4 text-[15px] text-ink-2 [&::-webkit-details-marker]:hidden">
            My books
            <span className="text-ink">{mine ? mine.size : "All"}</span>
          </summary>
          <form action={setBooksAction} className="mt-2 rounded-[14px] border border-line p-4">
            <p className="max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">Tick the apps you have. Prices, the best book and parlays will only use those. Tick none to see every book.</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
              {BOOK_NAMES.map(([key, title]) => (
                <li key={key}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
                    <input type="checkbox" name="book" value={key} defaultChecked={mine?.has(key) ?? false} className="h-5 w-5 shrink-0 accent-[var(--color-yes)]" />
                    {title}
                  </label>
                </li>
              ))}
            </ul>
            <button className="press mt-3 h-11 rounded-full bg-ink px-5 text-[15px] font-medium text-bg">Save my books</button>
          </form>
        </details>
      )}
      {!on ? (
        <p className="mt-6 border-y border-line py-5 text-[15px] text-ink-2">Sportsbook lines are not switched on yet.</p>
      ) : (
        <>
          {alerts.length > 0 && (
            <section className="mt-5" aria-label="Your alerts">
              <h2 className="text-[13px] text-ink-3">Your price alerts</h2>
              <ul className="mt-1 divide-y divide-line border-y border-line">
                {alerts.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] text-ink">{a.label}</p>
                      <p className="text-[13px] text-ink-3">{a.firedAt ? `Reached ${american(a.target)}` : `Waiting for ${american(a.target)} or better`}</p>
                    </div>
                    <form action={removePriceAlertAction}>
                      <input type="hidden" name="id" value={a.id} />
                      <button className="flex h-11 items-center text-[13px] text-ink-3">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {slips.length > 0 && (
            <section className="mt-5" aria-label="Your slips">
              <h2 className="text-[13px] text-ink-3">Slips you are tracking</h2>
              <ul className="mt-1 divide-y divide-line border-y border-line">
                {slips.map(({ s, legs, states, worth }) => {
                  const pays = worth?.pays ?? null;
                  const value = worth ? worth.value : s.value;
                  const status = worth?.status ?? s.status;
                  return (
                    <li key={s.id} className="py-3">
                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[15px] text-ink">
                            {legs.length === 1 ? "1 pick" : `${legs.length}-leg parlay`} at {s.book}
                          </p>
                          <p className="text-[13px] text-ink-3">
                            {slipMoney(s.stake)} staked{pays != null ? ` · pays ${slipMoney(pays)}` : ""}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={cn("font-score text-[22px] leading-none", status === "LOST" ? "text-no" : status === "WON" ? "text-yes" : "text-ink")}>{status === "LOST" ? "Lost" : status === "VOID" ? "Void" : value != null ? slipMoney(value) : "Open"}</p>
                          <p className="mt-1 text-[13px] text-ink-3">{status === "WON" ? "won" : status === "OPEN" && value != null ? "worth now" : status === "OPEN" ? "no price yet" : ""}</p>
                        </div>
                      </div>
                      <ul className="mt-2 space-y-1 text-[13px] text-ink-2">
                        {legs.map((leg, k) => {
                          const st = states?.[k];
                          return (
                            <li key={leg.pickId} className="flex justify-between gap-3">
                              <span className="min-w-0 truncate">
                                {leg.label} <span className="text-ink-3">· {leg.prop ? leg.prop.game : `${leg.away} at ${leg.home}`}</span>
                              </span>
                              <span className={cn("shrink-0", st?.state === "won" ? "text-yes" : st?.state === "lost" ? "text-no" : "text-ink-3")}>
                                {!st ? "" : st.state === "open" ? (st.chance != null ? `${Math.round(st.chance * 100)}% to hit` : "waiting") : st.state === "push" ? "push" : st.state}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {status === "OPEN" && value != null && (
                        <p className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
                          {value > s.stake * 1.2 ? `You are ahead. A cash-out offer above ${slipMoney(value)} beats holding; below it, holding is worth more on average.` : `A cash-out offer above ${slipMoney(value)} beats holding; below it, holding is worth more on average.`}
                        </p>
                      )}
                      <form action={removeSlipAction}>
                        <input type="hidden" name="id" value={s.id} />
                        <button className="flex h-11 items-center text-[13px] text-ink-3">Stop tracking</button>
                      </form>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <ParlayBuilder key={chosen?.key ?? "today"} defaultLeague={chosen ? (PARLAY_OF[chosen.key] ?? null) : null} />
          {/* The main leagues in a row; the other sixty-odd sports behind one button, so the row is never a mile long. */}
          <nav aria-label="Sports" className="scroll-row -mx-4 mt-5 flex gap-2 px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
            <Link href="/lines" aria-current={!chosen ? "page" : undefined} className={cn("chip shrink-0 whitespace-nowrap", !chosen ? "bg-ink text-bg" : "text-ink-2")}>
              Today
            </Link>
            {[...main, ...(chosen && !main.some((m) => m.key === chosen.key) ? [chosen] : [])].map((x) => (
              <Link key={x.key} href={`/lines?s=${x.key}`} aria-current={chosen?.key === x.key ? "page" : undefined} className={cn("chip shrink-0 whitespace-nowrap", chosen?.key === x.key ? "bg-ink text-bg" : "text-ink-2")}>
                {x.title}
              </Link>
            ))}
          </nav>
          {more.length > 0 && (
            <details className="mt-1">
              <summary className="flex h-11 w-fit cursor-pointer list-none items-center text-[13px] text-ink-3 [&::-webkit-details-marker]:hidden">More sports ({more.length})</summary>
              <nav aria-label="More sports" className="flex flex-wrap gap-2 pb-2">
                {more.map((x) => (
                  <Link key={x.key} href={`/lines?s=${x.key}`} aria-current={chosen?.key === x.key ? "page" : undefined} className={cn("chip whitespace-nowrap", chosen?.key === x.key ? "bg-ink text-bg" : "text-ink-2")}>
                    {x.title}
                  </Link>
                ))}
              </nav>
            </details>
          )}
          {!chosen ? (
            today.length === 0 ? (
              <p className="mt-6 border-y border-line py-5 text-[15px] text-ink-2">No priced games in the main sports right now. Pick a sport above for its full board.</p>
            ) : (
              <LinesBoard sections={today} />
            )
          ) : events.length === 0 ? (
            <p className="mt-6 border-y border-line py-5 text-[15px] text-ink-2">No priced games in {chosen.title} right now.</p>
          ) : (
            <>
              {value.length > 0 && (
                <section className="mt-5" aria-label="Best value">
                  <h2 className="text-[13px] text-ink-3">Best value in {chosen.title}</h2>
                  <ul className="mt-1 divide-y divide-line border-y border-line">
                    {value.map(({ event, pick, edge }) => (
                      <li key={pick.id} className="flex items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-[15px] text-ink">{pick.group === "Winner" && pick.label !== "Draw" ? `${pick.label} to win` : pick.label}</p>
                          <p className="truncate text-[13px] text-ink-3">
                            {event.away} at {event.home} · {pick.prices[0].title} · {pick.prices.length} books
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-score text-[22px] leading-none text-ink">{american(pick.prices[0].price)}</p>
                          <p className="mt-1 text-[13px] text-yes">{Math.round(edge * 100)}% over fair</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">The best posted price against the middle of all the books. A gap like this is often gone in minutes, so check the price at the book.</p>
                </section>
              )}
              <LinesBoard key={chosen.key} single sections={[{ title: chosen.title, sportKey: chosen.key, full: !exchangeOnly, note: exchangeOnly ? "Exchange prices, read just now. Sportsbook prices are refreshed a few times a day." : noneOfMine ? "None of your books has a price here, so every book is shown" : asOf ? `${mine ? "Your books" : "Every book"}, prices as of ${asOf}` : null, events }]} />
            </>
          )}
          <p className="mt-6 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
        </>
      )}
    </div>
  );
}

/** The parlay builder's league for a sport's board, so building from the NBA board starts with the NBA. */
const PARLAY_OF: Record<string, ParlayLeague> = { basketball_nba: "nba", americanfootball_nfl: "nfl", icehockey_nhl: "nhl", americanfootball_ncaaf: "ncaaf", basketball_ncaab: "ncaab", baseball_mlb: "mlb", soccer_epl: "epl" };

const easternDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
const MAX_SHOWN = 8;

/**
 * Each main sport's next day of games (today's, when it has any), soonest first. Read from what is
 * already in hand or free, so opening the tab costs nothing.
 */
async function todaySections(region: string | null, mine: Set<string> | null): Promise<BoardSection[]> {
  const now = Date.now();
  const leagues = TODAY_LEAGUES.flatMap((path) => {
    const l = LEAGUES.find((x) => x.path === path);
    return l && SPORT_KEYS[path] ? [{ path, title: l.name, key: SPORT_KEYS[path] }] : [];
  });
  const read = await Promise.all(leagues.map((l) => freeEvents(l.path, now).catch(() => ({ events: [], full: false }))));
  // Soonest first, so tonight's games lead and a league whose next game is tomorrow comes after them.
  const firstStart = (s: BoardSection) => Math.min(...s.events.map((e) => Date.parse(e.start)));
  const sections = leagues.flatMap((l, k): BoardSection[] => {
    // A game still listed a day after it started is a stale listing, not a live game.
    const all: BoardEvent[] = boardOf(localize(read[k].events, region), now).filter((e) => Date.parse(e.start) > now - 8 * 3_600_000).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    if (!all.length) return [];
    const kept = onlyBooks(all, mine);
    const board = kept.length ? kept : all;
    const others = !!mine && !kept.length;
    const dayOf = (e: (typeof board)[number]) => easternDay(Math.max(now, Date.parse(e.start)));
    const first = dayOf(board[0]);
    const day = board.filter((e) => dayOf(e) === first);
    const label = first === easternDay(now) ? "Today" : first === easternDay(now + 86_400_000) ? "Tomorrow" : new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long" }).format(new Date(Date.parse(day[0].start)));
    return [{ title: l.title, sportKey: l.key, full: read[k].full, note: `${label} \u00b7 ${others ? "none of your books has a price yet, showing others" : mine ? "your books" : read[k].full ? "every book" : "exchange prices"}`, events: day.slice(0, MAX_SHOWN), more: board.length - Math.min(day.length, MAX_SHOWN) }];
  });
  return sections.sort((a, b) => firstStart(a) - firstStart(b));
}
