import Link from "next/link";
import { redirect } from "next/navigation";
import { AdvisorRecord } from "@/components/advisor/Record";
import { BooksGate } from "@/components/lines/BooksGate";
import { lastLearnRun, propReport, tipsterReport, type Waiting } from "@/lib/advisor/calls";
import { userFamRecord, type Tally } from "@/lib/advisor/fam-picks";
import { american } from "@/lib/books/odds";
import type { LearnRun, SourceRecord } from "@/lib/advisor/learn";
import { currentWeights } from "@/lib/advisor/prop-model";
import { statLabel, type StatKey } from "@/lib/advisor/props";
import { GAMBLING_HELP } from "@/lib/age";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { trackPicksAction, untrackAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pick record" };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const lineOf = (r: { name: string; stat: string; line: number; under: boolean }) => (r.stat === "doubleDouble" || r.stat === "tripleDouble" ? `${r.name} ${r.under ? "no" : "a"} ${r.stat === "doubleDouble" ? "double-double" : "triple-double"}` : `${r.name} ${r.under ? `under ${r.line}` : `${Math.ceil(r.line)}+`} ${statLabel(r.stat as StatKey)}`);
const dayOf = (d: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6))));
const ERRORS: Record<string, string> = {
  empty: "Add a name or handle and at least one pick.",
  busy: "That is a lot of picks in an hour. Try again later.",
  many: "You are tracking 30 people already. Remove one first.",
  unread: "No player lines found in that. Write them like \"Luka 30+ points, Gobert over 11.5 rebounds\".",
};

function Line({ label, value, tone }: { label: string; value: string; tone?: "yes" | "no" }) {
  return (
    <li className="flex justify-between gap-3 py-3 text-[15px]">
      <span className="text-ink-2">{label}</span>
      <span className={tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-ink"}>{value}</span>
    </li>
  );
}
/**
 * The "Waiting on games" row, opening to the lines it counts: each one, its day, and the chance it was
 * picked at (and for a price gap, what the price paid was worth against the fair chance).
 */
function WaitingRow({ rows, count, gaps }: { rows: Waiting[]; count: number; gaps?: boolean }) {
  return (
    <li>
      <details open={count <= 12} className="group">
        <summary className="flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-3 py-3 text-[15px] [&::-webkit-details-marker]:hidden">
          <span className="text-ink-2">Waiting on games</span>
          <span className="flex items-center gap-2 text-ink">
            {count}
            <span aria-hidden className="text-ink-3 transition-transform duration-200 group-open:rotate-180">
              ▾
            </span>
          </span>
        </summary>
        <ul className="mb-3 divide-y divide-line rounded-xl border border-line px-3">
          {rows.map((r, i) => {
            // A gap is written down with the over's numbers; an under reads them the other way round.
            const fair = r.estimate == null ? null : r.under && gaps ? 1 - r.estimate : r.estimate;
            const paid = r.market == null ? null : r.under ? 1 - r.market : r.market;
            return (
              <li key={i} className="min-h-[44px] py-2 text-[15px]">
                <span className="block text-ink">{lineOf(r)}</span>
                <span className="block text-[13px] text-ink-3">
                  {dayOf(r.day)}
                  {gaps ? (fair != null && paid != null ? ` · worth ${pct(fair)}, paid ${pct(paid)}` : "") : fair != null ? ` · Fam ${pct(fair)}` : ""}
                </span>
              </li>
            );
          })}
          {count > rows.length && <li className="py-2 text-[13px] text-ink-3">And {count - rows.length} more.</li>}
        </ul>
      </details>
    </li>
  );
}

const signed = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(Math.round(n * 100))}%`;
const units = (n: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(1)} ${Math.abs(n) === 1 ? "unit" : "units"}`;
const dollars = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const hitSaid = (t: Tally) => `${t.won} of ${t.graded} hit (${pct(t.won / t.graded)})`;
const whenOf = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }).format(d) : "");

/** "Last learning run Nov 24, 7:02 AM: graded 412 lines, wrote down 1,180 for today's games." */
function learnedSaid(r: LearnRun): string {
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }).format(new Date(r.at));
  const what = `graded ${r.graded.toLocaleString("en-US")} ${r.graded === 1 ? "line" : "lines"}, wrote down ${r.logged.toLocaleString("en-US")} for the day's games`;
  return r.ok ? `Last learning run ${when} ET: ${what}.` : `Last learning run ${when} ET had a problem (${r.failed.join(", ")}); it is tried again within the hour.`;
}

/** The signed-in user's own record with Fam: the picks they placed, at their prices, and the ones they passed on. */
function YourPicks({ r }: { r: Awaited<ReturnType<typeof userFamRecord>> }) {
  const any = r.shown.graded + r.shown.open + r.shown.void > 0;
  const placed = r.took.graded + r.took.open + r.took.void;
  return (
    <section id="yours" className="mt-6 scroll-mt-20" aria-label="Your picks">
      <h2 className="text-[17px] font-medium text-ink">Your picks</h2>
      <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">Only the Fam picks shown to you, split into the ones you placed and the ones you passed on. Placed picks are graded at the price you got. Tap "I placed this" under any of Fam's picks to log one.</p>
      {!any ? (
        <p className="mt-2 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">Nothing yet. Build a parlay or ask Fam for picks, and every pick it shows you lands here once its game is played.</p>
      ) : (
        <>
          <h3 className="mt-4 text-[13px] text-ink-3">You placed</h3>
          {placed === 0 ? (
            <p className="mt-1 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">None logged yet. Tap "I placed this" under Fam's picks when you bet one.</p>
          ) : (
            <ul className="mt-1 divide-y divide-line border-y border-line">
              <Line label="Legs placed" value={String(placed)} />
              {r.took.graded > 0 && <Line label="Hit" value={hitSaid(r.took)} />}
              {r.took.perPick != null && r.took.units != null && <Line label="Return at your prices" value={`${signed(r.took.perPick)} per pick · ${units(r.took.units)}`} tone={r.took.perPick >= 0 ? "yes" : "no"} />}
              {r.money.slips > 0 && <Line label={`Your ${r.money.slips} settled ${r.money.slips === 1 ? "slip" : "slips"}`} value={`${dollars(r.money.staked)} in, ${dollars(Math.round(r.money.back * 100) / 100)} back`} tone={r.money.back >= r.money.staked ? "yes" : "no"} />}
              {r.took.void > 0 && <Line label="Voided" value={String(r.took.void)} />}
              {r.took.open > 0 && <Line label="Waiting on games" value={String(r.took.open)} />}
            </ul>
          )}
          <h3 className="mt-4 text-[13px] text-ink-3">You passed on</h3>
          {r.skipped.graded === 0 ? (
            <p className="mt-1 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">{r.skipped.open ? `${r.skipped.open} waiting on their games.` : "None graded yet."}</p>
          ) : (
            <ul className="mt-1 divide-y divide-line border-y border-line">
              <Line label="Hit" value={hitSaid(r.skipped)} />
              {r.skipped.perPick != null && <Line label="Return at the price Fam showed" value={`${signed(r.skipped.perPick)} per pick`} tone={r.skipped.perPick >= 0 ? "yes" : "no"} />}
              {r.skipped.open > 0 && <Line label="Waiting on games" value={String(r.skipped.open)} />}
            </ul>
          )}
          {r.took.graded >= 3 && r.skipped.graded >= 3 && (
            <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">
              The Fam picks you took hit {pct(r.took.won / r.took.graded)}; the ones you passed on hit {pct(r.skipped.won / r.skipped.graded)}.
              {r.took.graded + r.skipped.graded < 40 ? " Still a small sample: a few games either way swings this a lot." : ""}
            </p>
          )}
          {r.recent.length > 0 && (
            <ul className="mt-3 divide-y divide-line border-y border-line">
              {r.recent.map((p, i) => (
                <li key={i} className="flex min-h-[48px] items-center justify-between gap-3 py-2 text-[15px]">
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{p.title}</span>
                    <span className="block truncate text-[13px] text-ink-3">
                      {whenOf(p.start)}
                      {p.slipId ? ` · placed${p.placedPrice != null ? ` at ${american(p.placedPrice)}` : ""}` : " · passed"}
                      {p.actual != null ? ` · got ${p.actual}` : ""}
                    </span>
                  </span>
                  <span className={p.status === "WON" ? "text-yes" : p.status === "LOST" ? "text-no" : "text-ink-3"}>{p.status === "WON" ? "Hit" : p.status === "LOST" ? "Missed" : p.status === "VOID" ? "Void" : "Open"}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
const money = (r: SourceRecord) => (r.perBet == null ? null : `${r.perBet >= 0 ? "+" : "−"}${Math.abs(Math.round(r.perBet * 100))}% per bet`);

/**
 * How picks have actually done: Fam's own, graded every morning from the box scores, whether its
 * chances match what happens, and the record of anyone the user is tracking.
 */
export default async function PickRecord({ searchParams }: { searchParams: Promise<{ err?: string; added?: string; missed?: string; who?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/props/record");
  const access = await booksAccessOf(user.id);
  if (access !== "yes") return <BooksGate title="Pick record" access={access} />;
  const q = await searchParams;
  const [report, { tuned }, tipsters, mine, learned] = await Promise.all([propReport(prisma), currentWeights(), prisma.tipster.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" } }), userFamRecord(prisma, user.id), lastLearnRun(prisma)]);
  const tracked = await Promise.all(tipsters.map(async (t) => ({ ...t, ...(await tipsterReport(prisma, t.id)) })));
  const fam = report.fam;

  return (
    <div>
      <h1 className="title-lg">Pick record</h1>
      <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">Every player line Fam picks is written down before the game and graded the next morning from the box score. The same goes for every priced line on the board, which is what Fam learns from, and for anyone you track below.</p>
      <nav className="mt-4 flex gap-2" aria-label="Lines sections">
        <Link href="/props" className="flex h-11 items-center rounded-full border border-line px-4 text-[15px] text-ink-2">
          Player props
        </Link>
        <Link href="/props/record" aria-current="page" className="flex h-11 items-center rounded-full border border-ink bg-ink px-4 text-[15px] font-medium text-bg">
          Record
        </Link>
      </nav>

      <YourPicks r={mine} />

      <section className="mt-8" aria-label="Fam's picks">
        <h2 className="text-[17px] font-medium text-ink">Fam's picks</h2>
        {fam.graded === 0 ? (
          <>
            <p className="mt-1 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">{fam.open ? "None graded yet." : "No picks graded yet."} Ask Fam for player props and they land here once the games are played.</p>
            {fam.open > 0 && (
              <ul className="mt-1 border-y border-line">
                <WaitingRow rows={report.waiting} count={fam.open} />
              </ul>
            )}
          </>
        ) : (
          <ul className="mt-1 divide-y divide-line border-y border-line">
            <Line label="Picks graded" value={`${fam.won} of ${fam.graded} hit (${pct(fam.won / fam.graded)})`} />
            {money(fam) && <Line label="Return at the market's price" value={money(fam)!} tone={fam.perBet! >= 0 ? "yes" : "no"} />}
            {fam.void > 0 && <Line label="Voided (player sat)" value={String(fam.void)} />}
            {fam.open > 0 && <WaitingRow rows={report.waiting} count={fam.open} />}
          </ul>
        )}
        {report.recent.length > 0 && (
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {report.recent.map((r, i) => (
              <li key={i} className="flex min-h-[48px] items-center justify-between gap-3 py-2 text-[15px]">
                <span className="min-w-0">
                  <span className="block truncate text-ink">{lineOf(r)}</span>
                  <span className="block text-[13px] text-ink-3">
                    {dayOf(r.day)}
                    {r.actual != null ? ` · got ${r.actual}` : ""}
                    {r.estimate != null ? ` · Fam had it at ${pct(r.estimate)}` : ""}
                  </span>
                </span>
                <span className={r.status === "WON" ? "text-yes" : r.status === "LOST" ? "text-no" : "text-ink-3"}>{r.status === "WON" ? "Hit" : r.status === "LOST" ? "Missed" : "Void"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-label="Price gaps">
        <h2 className="text-[17px] font-medium text-ink">Price gaps</h2>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">Lines where one book paid more than the sharpest books said the line was worth. Graded at the price that book paid, so this is the honest test of whether shopping prices makes money.</p>
        {report.edge.graded === 0 ? (
          report.edge.open ? (
            <ul className="mt-2 border-y border-line">
              <WaitingRow rows={report.edgeWaiting} count={report.edge.open} gaps />
            </ul>
          ) : (
            <p className="mt-2 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">None graded yet. Ask Fam for tonight's best bets.</p>
          )
        ) : (
          <ul className="mt-1 divide-y divide-line border-y border-line">
            <Line label="Graded" value={`${report.edge.won} of ${report.edge.graded} hit (${pct(report.edge.won / report.edge.graded)})`} />
            {money(report.edge) && <Line label="Return at the price paid" value={money(report.edge)!} tone={report.edge.perBet! >= 0 ? "yes" : "no"} />}
            {report.edge.open > 0 && <WaitingRow rows={report.edgeWaiting} count={report.edge.open} gaps />}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-label="Are Fam's chances right">
        <h2 className="text-[17px] font-medium text-ink">Are Fam's chances right?</h2>
        {report.board.graded < 50 ? (
          <p className="mt-1 max-w-[62ch] text-[15px] leading-[1.5] text-ink-2">{report.board.graded} board lines graded so far. Once there are a few hundred this shows, for each range of chances Fam gave, how often those lines actually hit, next to the market's numbers.</p>
        ) : (
          <>
            <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">On {report.board.graded.toLocaleString("en-US")} graded board lines. A good number hits about as often as it says.</p>
            <table className="mt-2 w-full border-y border-line text-[15px] tabular-nums">
              <thead>
                <tr className="text-left text-[13px] text-ink-3">
                  <th className="py-2 font-normal">Fam said</th>
                  <th className="py-2 font-normal">Lines</th>
                  <th className="py-2 text-right font-normal">Hit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.buckets.map((b) => (
                  <tr key={b.from}>
                    <td className="py-2 text-ink-2">{pct(b.from)} to {pct(b.to)}</td>
                    <td className="py-2 text-ink-2">{b.n.toLocaleString("en-US")}</td>
                    <td className="py-2 text-right text-ink">{pct(b.hit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p className="mt-2 max-w-[62ch] text-[13px] leading-[1.45] text-ink-3">
          {tuned && tuned.n >= 80
            ? `Fam refits itself every morning. Last refit ${new Date(tuned.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} on ${tuned.n.toLocaleString("en-US")} graded lines: Fam's chances scored ${tuned.loss.toFixed(3)}, the market's ${tuned.marketLoss.toFixed(3)} (lower is better).`
            : "Fam refits itself every morning once enough lines are graded. Until then it uses its starting weights."}{" "}
          {learned && learned.day ? `${learnedSaid(learned)} ` : ""}
          Nobody hits every pick, and the market is hard to beat. This page is here so you can see exactly how close Fam gets.
        </p>
      </section>

      <section className="mt-8" aria-label="People you track">
        <h2 className="text-[17px] font-medium text-ink">Track someone's picks</h2>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-[1.45] text-ink-2">Paste the player lines someone posted, on X or anywhere else, before their games start. They get graded the next morning, so you can see who is actually worth listening to.</p>
        {q.err && ERRORS[q.err] && <p className="mt-3 text-[15px] text-no">{ERRORS[q.err]}</p>}
        {q.added != null && !q.err && <p className="mt-3 text-[15px] text-ink">{q.added === "0" ? "None of those could be added." : `Added ${q.added} ${q.added === "1" ? "pick" : "picks"}.`}</p>}
        {q.missed && (
          <ul className="mt-1 text-[13px] leading-[1.45] text-ink-2">
            {q.missed.split("|").map((m) => (
              <li key={m}>Skipped {m}</li>
            ))}
          </ul>
        )}
        <form action={trackPicksAction} className="mt-3 flex flex-col gap-2">
          <input name="handle" required minLength={2} maxLength={40} autoComplete="off" autoCapitalize="none" aria-label="Their name or handle" placeholder="@handle or a name" className="h-11 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none" />
          <textarea name="picks" required minLength={5} maxLength={2000} rows={3} aria-label="Their picks" placeholder="Luka 30+ points, Gobert over 11.5 rebounds, Mahomes 250+ passing yards" className="rounded-[10px] border border-line bg-transparent px-3 py-2 text-[15px] leading-[1.45] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none" />
          <button className="press h-11 self-start rounded-full bg-ink px-4 text-[15px] font-medium text-bg">Track these</button>
        </form>
        {tracked.length > 0 && (
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {tracked.map((t) => (
              <li key={t.id} id={t.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] text-ink">{t.handle}</span>
                    <span className="block text-[13px] text-ink-2">
                      {t.record.graded ? `${t.record.won} of ${t.record.graded} hit (${pct(t.record.won / t.record.graded)})` : "Nothing graded yet"}
                      {money(t.record) ? ` · ${money(t.record)}` : ""}
                      {t.record.open ? ` · ${t.record.open} waiting` : ""}
                    </span>
                  </span>
                  <form action={untrackAction}>
                    <input type="hidden" name="id" value={t.id} />
                    <button className="flex h-11 items-center px-2 text-[13px] text-ink-3 underline underline-offset-2" aria-label={`Stop tracking ${t.handle}`}>
                      Remove
                    </button>
                  </form>
                </div>
                {t.rows.length > 0 && (
                  <ul className="mt-1 text-[13px] leading-[1.6] text-ink-2">
                    {t.rows.slice(0, 6).map((r) => (
                      <li key={r.id} className="flex justify-between gap-3">
                        <span className="truncate">
                          {dayOf(r.day)} · {lineOf(r)}
                          {r.actual != null ? ` · got ${r.actual}` : ""}
                        </span>
                        <span className={r.status === "WON" ? "text-yes" : r.status === "LOST" ? "text-no" : "text-ink-3"}>{r.status === "WON" ? "Hit" : r.status === "LOST" ? "Missed" : r.status === "VOID" ? "Void" : "Open"}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {/* Fam's calls on games (good price / poor price), next to its player lines: the whole record in one place. */}
      <AdvisorRecord />
      <p className="mt-6 text-[13px] text-ink-3">{GAMBLING_HELP}</p>
    </div>
  );
}
