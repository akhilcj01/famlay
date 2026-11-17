import Link from "next/link";
import { redirect } from "next/navigation";
import { AskBox } from "@/components/advisor/AskBox";
import { LinesBoard } from "@/components/lines/LinesBoard";
import { booksAccessOf, getCurrentUser, regionOf } from "@/lib/auth";
import { GAMBLING_HELP } from "@/lib/age";
import { bookEvents, bookOddsAt, bookSports, booksOn } from "@/lib/books/feed";
import { confirmBooksAgeAction, removePriceAlertAction, removeSlipAction } from "@/app/actions";
import { LEAN_MIN_CALLS, recordSummary, trustLean } from "@/lib/advisor/record";
import { legStates, slipLegs, slipMoney, slipWorth } from "@/lib/books/slips";
import { SPORT_KEYS, american, boardOf, localize, valuePicks } from "@/lib/books/odds";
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
  if (access !== "yes")
    return (
      <div>
        <h1 className="title-lg">Lines</h1>
        {access === "no" ? (
          <p className="mt-6 max-w-[60ch] border-y border-line py-5 text-[15px] leading-[1.5] text-ink-2">Sportsbook prices, parlays and price advice are for people 21 and over. Friend bets work the same as always.</p>
        ) : (
          <form action={confirmBooksAgeAction} className="mt-6 border-y border-line py-5">
            <p className="max-w-[60ch] text-[15px] leading-[1.5] text-ink-2">This part shows what sportsbooks are posting, suggests parlays and says which prices are good. It is for people 21 and over, and it never places a bet for you.</p>
            <button className="press mt-4 h-11 rounded-full bg-ink px-5 text-[15px] font-medium text-bg">I am 21 or older</button>
            <p className="mt-3 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
          </form>
        )}
      </div>
    );
  const on = booksOn();

  const main = LEAGUES.filter((l) => SPORT_KEYS[l.path]).map((l) => ({ key: SPORT_KEYS[l.path], title: l.name === "College basketball" && /womens/.test(l.path) ? "Women's college basketball" : l.name }));
  const more = on ? (await bookSports()).filter((x) => !main.some((m) => m.key === x.key)).map((x) => ({ key: x.key, title: x.title })) : [];
  const sports = [...main, ...more];
  const chosen = sports.find((x) => x.key === s) ?? null;

  const league = chosen ? `books/${chosen.key}` : null;
  const events = league && on ? boardOf(localize(await bookEvents(league), await regionOf(user.id))) : [];
  const at = league && events.length ? await bookOddsAt(league) : null;
  const value = valuePicks(events);
  const alerts = on ? await prisma.priceAlert.findMany({ where: { userId: user.id, OR: [{ firedAt: null }, { firedAt: { gt: new Date(Date.now() - 2 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
  // Slips the user logged, each valued from prices in hand (no odds are bought for this).
  const slipRows = on ? await prisma.slip.findMany({ where: { userId: user.id, OR: [{ status: "OPEN" }, { closedAt: { gt: new Date(Date.now() - 2 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 12 }) : [];
  const slips = await Promise.all(
    slipRows.map(async (s) => {
      const legs = slipLegs(s.legs);
      const states = s.status === "OPEN" ? await legStates(legs, s.createdAt).catch(() => legs.map(() => ({ state: "open" as const, chance: null }))) : null;
      return { s, legs, states, worth: states ? slipWorth(s.stake, legs, states) : null };
    }),
  );
  const record = on ? await recordSummary(prisma) : null;
  const asOf = at ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(at) : null;

  return (
    <div>
      <h1 className="title-lg">Lines</h1>
      <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-2">What the sportsbooks are posting. Tap prices to build a parlay and see which book pays most.</p>
      <section className="mt-5" aria-label="Ask about a game">
        <AskBox examples={["Ask about any game on tonight", "Is the Lakers moneyline a good price?", "Who wins Chiefs at Bills?"]} />
      </section>
      <p className="mt-3 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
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
                                {leg.label} <span className="text-ink-3">· {leg.away} at {leg.home}</span>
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
          <nav aria-label="Sports" className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {sports.map((x) => (
              <Link key={x.key} href={`/lines?s=${x.key}`} aria-current={chosen?.key === x.key ? "page" : undefined} className={cn("chip shrink-0 whitespace-nowrap", chosen?.key === x.key ? "bg-ink text-bg" : "text-ink-2")}>
                {x.title}
              </Link>
            ))}
          </nav>
          {!chosen ? (
            <p className="mt-6 text-[15px] text-ink-3">Pick a sport.</p>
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
              <LinesBoard key={chosen.key} sport={chosen.title} sportKey={chosen.key} events={events} asOf={asOf} />
            </>
          )}
          {record && (
            <section className="mt-10 border-t border-line pt-5" aria-label="The advisor's record">
              <h2 className="text-[13px] text-ink-3">How the advisor has done</h2>
              {record.settled < 20 ? (
                <p className="mt-1 max-w-[60ch] text-[15px] leading-[1.5] text-ink-2">
                  {record.settled === 0 ? "No calls have been settled yet." : `${record.settled} calls settled so far.`} Every call it makes is written down and marked right or wrong once the game is played. It takes a few dozen before the numbers mean anything.
                </p>
              ) : (
                <ul className="mt-1 divide-y divide-line border-y border-line text-[15px]">
                  <li className="flex justify-between gap-3 py-3">
                    <span className="text-ink-2">Calls settled</span>
                    <span className="text-ink">{record.settled.toLocaleString("en-US")}</span>
                  </li>
                  {record.goodCalls > 0 && record.goodReturn != null && (
                    <li className="flex justify-between gap-3 py-3">
                      <span className="text-ink-2">Marked "good price": {record.goodWon} of {record.goodCalls} won</span>
                      <span className={record.goodReturn >= 0 ? "text-yes" : "text-no"}>
                        {record.goodReturn >= 0 ? "+" : "\u2212"}
                        {Math.abs(Math.round(record.goodReturn * 100))}% per bet
                      </span>
                    </li>
                  )}
                  {record.marketBrier != null && (
                    <li className="flex justify-between gap-3 py-3">
                      <span className="text-ink-2">Market number, error (lower is better)</span>
                      <span className="text-ink">{record.marketBrier.toFixed(3)}</span>
                    </li>
                  )}
                  {record.leanCalls > 0 && record.leanBrier != null && record.marketBrierOnLeanCalls != null && (
                    <li className="flex justify-between gap-3 py-3">
                      <span className="text-ink-2">Advisor's own lean, on {record.leanCalls} calls</span>
                      <span className="text-ink">
                        {record.leanBrier.toFixed(3)} vs market {record.marketBrierOnLeanCalls.toFixed(3)}
                      </span>
                    </li>
                  )}
                </ul>
              )}
              <p className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">
                {trustLean(record) ? "The advisor's own lean has beaten the market's number over enough calls, so it now decides the verdict." : `The advisor's own lean is shown as an opinion only. It starts deciding the verdict once it has beaten the market's number over ${LEAN_MIN_CALLS} settled calls.`} Past results do not promise future ones.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}
