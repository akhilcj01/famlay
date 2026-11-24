import { ArrowsClockwiseIcon, CaretLeftIcon, CheckCircleIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { DebtList, SettleUpAll } from "@/components/DebtList";
import { LeadMomentGate } from "@/components/lead/LeadMoment";
import { Monogram } from "@/components/market/Monogram";
import { RevokeRivalryLink } from "@/components/rivalry/RevokeRivalryLink";
import { ShareRivalryButton } from "@/components/rivalry/ShareRivalryButton";
import { getCurrentUser } from "@/lib/auth";
import { canUnmarkPaid } from "@/lib/bets";
import { prisma } from "@/lib/db";
import { netLine, recordText, type NetLine } from "@/lib/home-ledgers";
import { isFresh, quietLine } from "@/lib/lead-change";
import { activeRivalryLink, liveRivalryLinks, rivalryCardPath, rivalryLinkPath } from "@/lib/rivalry-link";
import { leadEventsFor, leadMomentsFor } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";
import { fmtImplied, fmtOdds, fmtSideLabel, minus, shortDate, streakText } from "@/lib/market-view";
import { IOU_DISCLAIMER, STAKE_TYPES, formatStake, isCountStake, isIouStake } from "@/lib/stakes";
import { rivalry, streakLabel, userRecord } from "@/lib/stats";
import { cn } from "@/lib/util";

export const dynamic = "force-dynamic";

const toneText = { up: "text-yes", down: "text-no", even: "text-ink-2" } as const;

function Nets({ nets }: { nets: NetLine[] }) {
  return (
    <span className="num-md flex flex-wrap gap-x-3 gap-y-1">
      {nets.map((x) => (
        <span key={x.stakeType} className={toneText[x.tone]}>
          {x.text}
        </span>
      ))}
    </span>
  );
}

/**
 * Phone tab bar clearance (BottomNav: fixed, 60px row + hairline + safe area). Sections and every link or
 * button inside them scroll to rest above the bar when focused, jumped to, or scrolled into view, and
 * below the sticky header at the top. Reset at lg, where the SideRail replaces the tab bar.
 */
const CLEAR_NAV =
  "scroll-mt-20 scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] [&_:is(a,button)]:scroll-mb-[calc(5rem+env(safe-area-inset-bottom))] lg:scroll-mb-4 lg:[&_:is(a,button)]:scroll-mb-4";

const CHIP = { W: "bg-yes-tint text-yes", L: "bg-no-tint text-no", P: "bg-surface-2 text-flat" } as const;
const CHIP_NAME = { W: "Won", L: "Lost", P: "Push" } as const;

/**
 * Friend head-to-head (DIRECTION §3.5, §4.14): scoreboard header with monograms, the record in
 * Archivo, streak and the ahead/behind bar; season net per stake; open IOUs with Settle up; and the
 * history of bets where you two locked opposite sides, as a dated ledger. "Call a rematch" opens the
 * composer prefilled with the last bet between you (/new?q=…).
 */
export default async function Rivalry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getCurrentUser();
  if (!me) redirect(`/welcome?next=/rivals/${id}`);
  const them = await prisma.user.findUnique({ where: { id }, select: { id: true, username: true } });
  if (!them || them.id === me.id) notFound();
  const base = await appUrl();
  const [r, myRec, theirRec, [leadEvent], moments, myLink, liveLinks] = await Promise.all([
    rivalry(prisma, me.id, them.id),
    userRecord(prisma, me.id),
    userRecord(prisma, them.id),
    leadEventsFor(prisma, me.id, { friendId: them.id }),
    leadMomentsFor(prisma, me, { friendId: them.id, base, limit: 1 }),
    activeRivalryLink(prisma, me.id, them.id),
    liveRivalryLinks(prisma, me.id, them.id),
  ]);
  // Lead-change moment (§4.15): a fresh celebration opens once per user (server seen flag, any
  // device); the other side gets one quiet line.
  const fresh = leadEvent && isFresh(leadEvent, new Date()) ? leadEvent : null;
  const quiet = fresh ? quietLine(fresh) : null;
  // Public link: minted on the first Share tap, revocable by either player (lib/rivalry-link.ts).
  const link = myLink ? { url: `${base}${rivalryLinkPath(myLink.token)}`, imageUrl: rivalryCardPath(myLink.token, "square", r) } : null;

  const decided = r.wins + r.losses;
  const share = decided ? r.wins / decided : null;
  const lead = r.wins - r.losses;
  const standing = !decided && !r.pushes ? "No results yet" : lead > 0 ? `You lead by ${lead}` : lead < 0 ? `${them.username} leads by ${-lead}` : "All square";
  const tone = lead > 0 ? "up" : lead < 0 ? "down" : "even";

  // Season net (never changes when IOUs are paid) and what's still open, by stake, Bragging first.
  const byStake = (m: Partial<Record<string, number>>) =>
    STAKE_TYPES.map((t) => (m[t] != null ? netLine(t, m[t]!) : null)).filter((x): x is NetLine => !!x);
  const nets = byStake(r.net);
  const hasIou = nets.some((x) => isIouStake(x.stakeType));

  // Open IOUs (money, meals, cents, favors), plus ones I marked paid in the last 24h so "Not settled?" stays reachable.
  const now = new Date();
  const ious = r.transfers.filter((t) => isIouStake(t.stakeType) && (!t.paidAt || canUnmarkPaid(t, me.id, now)));
  const unpaid = r.unpaid.filter((t) => isIouStake(t.stakeType));
  const owedLines = (sign: 1 | -1) =>
    byStake(Object.fromEntries(STAKE_TYPES.filter(isIouStake).map((t) => [t, unpaid.filter((x) => x.stakeType === t && (sign > 0 ? x.toId === me.id : x.fromId === me.id)).reduce((s, x) => s + x.amount, 0)])))
      .map((x) => formatStake(Math.abs(x.amount), x.stakeType))
      .join(", ");
  const theyOwe = owedLines(1);
  const youOwe = owedLines(-1);

  // Rematch: the latest bet between you, as its creator typed or said it.
  const last = [...r.games, ...r.openGames].sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  const rematchHref = last ? `/new?q=${encodeURIComponent((last.prompt?.trim() || last.title).slice(0, 280))}` : `/new?q=${encodeURIComponent(`${me.username} vs ${them.username}: `)}`;

  const history = [...r.openGames.map((g) => ({ ...g, open: true as const })), ...r.games.map((g) => ({ ...g, open: false as const }))];

  const mePct = share != null ? Math.round(share * 100) : null;
  const label = "text-[13px] text-ink-3";

  return (
    <div className="bleed-desktop">
      {moments.length > 0 && <LeadMomentGate events={moments} />}
      <div className="flex items-center justify-between gap-3">
        <Link href="/friends" className="press -ml-1 inline-flex h-11 items-center gap-1 pr-2 text-[13px] text-ink-2 hover:text-ink">
          <CaretLeftIcon size={16} aria-hidden />
          Rivals
        </Link>
        {r.games.length > 0 && (
          <ShareRivalryButton
            friendId={them.id}
            link={link}
            title={`${me.username} vs ${them.username} on Famlay`}
            text={`${me.username} ${r.wins}–${r.losses} ${them.username}. Run it back on Famlay.`}
          />
        )}
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-x-14">
        <div className="min-w-0">
          {/* Matchup (§3.5): a person at each end, the head-to-head record between them, the line under it. */}
          <section className="mt-3" aria-label={`You vs ${them.username}: ${r.wins} to ${r.losses}${r.pushes ? `, ${r.pushes} pushes` : ""}. ${standing}.`}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-3" aria-hidden>
              <div className="min-w-0">
                <Monogram id={me.id} name={me.username} size={40} />
                <p className="mt-2.5 truncate text-[15px] font-medium text-ink">You</p>
                <p className="num mt-0.5 text-[13px] text-ink-3">{recordText(myRec)} overall</p>
              </div>
              <div className="flex flex-col items-center">
                <p className="num-hero flex items-baseline gap-2">
                  <AnimatedNumber value={r.wins} duration={0.6} className={lead >= 0 ? "text-ink" : "text-ink-3"} />
                  <span className="text-ink-3">–</span>
                  <AnimatedNumber value={r.losses} duration={0.6} className={lead <= 0 ? "text-ink" : "text-ink-3"} />
                </p>
                <p className="mt-2 text-[13px] text-ink-3">Head to head{r.pushes ? ` · ${r.pushes} push${r.pushes === 1 ? "" : "es"}` : ""}</p>
              </div>
              <div className="flex min-w-0 flex-col items-end text-right">
                <Monogram id={them.id} name={them.username} size={40} />
                <p className="mt-2.5 max-w-full truncate text-[15px] font-medium text-ink-2">{them.username}</p>
                <p className="num mt-0.5 text-[13px] text-ink-3">{recordText(theirRec)} overall</p>
              </div>
            </div>

            {/* The line: your share of decided bets. */}
            <span className="mt-5 flex h-2 gap-[3px]" aria-hidden>
              {mePct != null ? (
                <>
                  <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${Math.min(97, Math.max(3, mePct))}%` }} />
                  <span className="h-full flex-1 rounded-full bg-surface-3" />
                </>
              ) : (
                <span className="h-full flex-1 rounded-full bg-surface-3" />
              )}
            </span>
            <div className="num mt-2 flex justify-between text-[13px] text-ink-2" aria-hidden>
              <span>{mePct != null ? `${mePct}%` : "–"}</span>
              <span>{mePct != null ? `${100 - mePct}%` : "–"}</span>
            </div>

            <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px]">
              <span className={toneText[tone]}>{standing}</span>
              {r.streak && (
                <>
                  <span className="text-ink-3" aria-hidden>
                    ·
                  </span>
                  <span className={cn("num", r.streak.kind === "W" ? "text-gold" : "text-no")}>{streakText(r.streak)}</span>
                  <span className="text-ink-2">{streakLabel(r.streak)}</span>
                </>
              )}
            </p>
            {quiet && <p className="mt-1 text-[13px] text-ink-2">{quiet}</p>}

            {r.last10.length > 0 && (
              <div className="mt-6 flex items-center justify-between gap-4 border-t border-line pt-4">
                <p className={label}>Last {r.last10.length}</p>
                <ol className="flex flex-row-reverse gap-[5px]" aria-label={`Last ${r.last10.length} results, oldest first`}>
                  {r.last10.map((g, i) => (
                    <li key={`${g.betId}-${g.market}-${i}`} className={cn("num grid h-[22px] w-[22px] place-items-center rounded-full text-[11px] font-medium", CHIP[g.result])} aria-label={CHIP_NAME[g.result]}>
                      {g.result}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {(nets.length > 0 || r.open > 0) && (
              <div className="mt-4 grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1.5 border-t border-line pt-4">
                <div className="min-w-0">
                  <p className={label}>Season net</p>
                  <div className="mt-1">{nets.length ? <Nets nets={nets} /> : <p className="text-[13px] text-ink-2">Bragging rights only</p>}</div>
                </div>
                <div className="text-right">
                  <p className={label}>Open</p>
                  <p className="num-md mt-1">{r.open}</p>
                </div>
                {hasIou && <p className="col-span-2 text-[12px] leading-[1.45] text-ink-3">{IOU_DISCLAIMER}. Paying an IOU doesn&apos;t change the season net.</p>}
              </div>
            )}
          </section>

          <div className="mt-6 flex gap-2">
            <Link href={rematchHref} className="press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg">
              {last ? <ArrowsClockwiseIcon size={18} aria-hidden /> : <PlusIcon size={18} aria-hidden />}
              {last ? "Call a rematch" : `Call a bet vs ${them.username}`}
            </Link>
            {unpaid.length > 0 && (
              <a href="#settle" className="press flex h-12 items-center justify-center gap-2 rounded-full border border-line-strong px-5 text-[15px] font-medium text-ink hover:bg-surface-2">
                <CheckCircleIcon size={18} aria-hidden />
                Settle up
              </a>
            )}
          </div>

          {liveLinks > 0 && <RevokeRivalryLink friendId={them.id} friendName={them.username} className="mt-4" />}
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {ious.length > 0 && (
            <section id="settle" className={cn("mt-10 lg:mt-3", CLEAR_NAV)} aria-labelledby="settle-h">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h2 id="settle-h" className={label}>
                  {unpaid.length ? "Open IOUs" : "Recently settled"}
                </h2>
                {unpaid.length > 0 && <span className="num text-[13px] text-ink-2">{unpaid.length}</span>}
              </div>
              {(theyOwe || youOwe) && (
                <p className="mb-3 text-[15px] text-ink">
                  {[theyOwe && `${them.username} owes you ${theyOwe}`, youOwe && `You owe ${them.username} ${youOwe}`].filter(Boolean).join(" · ")}
                </p>
              )}
              <DebtList
                meId={me.id}
                debts={ious.map((t) => ({
                  id: t.id,
                  amount: t.amount,
                  stakeType: t.stakeType,
                  label: t.bet.stakeLabel ?? null,
                  paidAt: t.paidAt?.toISOString() ?? null,
                  canUnmark: canUnmarkPaid(t, me.id, now),
                  from: t.from,
                  to: t.to,
                  note: t.bet.title,
                }))}
              />
              <div className="mt-3">
                <SettleUpAll ids={unpaid.map((t) => t.id)} label={`Settle up with ${them.username}`} />
              </div>
              <p className="mt-2 text-[13px] text-ink-3">Famlay never moves money. Square up however you like, then mark it paid.</p>
            </section>
          )}
        </div>

        <section id="history" className={cn("mt-10 min-w-0 lg:col-start-1", CLEAR_NAV)} aria-labelledby="history-h">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="history-h" className={label}>
              History
            </h2>
            {history.length > 0 && <span className="num text-[13px] text-ink-2">{history.length}</span>}
          </div>
          <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">
            Bets where you and {them.username} locked opposite sides of the same line, including group and side bets where each of you backed a different person. Same-side picks don&apos;t count.
          </p>
          {history.length ? (
            <ul className="mt-3 border-t border-line">
              {history.slice(0, 40).map((g, i) => (
                <li key={`${g.betId}-${g.market}-${i}`} className="border-b border-line">
                  <Link href={`/b/${g.slug}`} className="press grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-3 py-3.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-1">
                    <span className="num pt-0.5 text-[12px] leading-5 text-ink-3">{shortDate(g.at)}</span>
                    <span className="min-w-0">
                      <span className="line-clamp-2 text-[15px] leading-[1.35] text-ink">{g.title}</span>
                      <span className="mt-1 line-clamp-2 text-[13px] leading-[1.4] text-ink-3">
                        {g.market} · you took {fmtSideLabel(g.myPick)}, {them.username} took {fmtSideLabel(g.theirPick)}
                      </span>
                    </span>
                    <span className="flex flex-col items-end gap-1.5">
                      {g.open ? (
                        <>
                          <span className="flex h-6 items-center gap-1.5 text-[12px] text-ink-2">
                            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-yes" />
                            Open
                          </span>
                          <span className="num text-[13px] text-ink-2" title={`You locked at ${fmtOdds(g.myOdds)}`}>
                            {fmtImplied(g.myProb)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className={cn("num grid h-6 w-6 place-items-center rounded-full text-[11px] font-medium", CHIP[g.result])} aria-label={CHIP_NAME[g.result]}>
                            {g.result}
                          </span>
                          {g.net != null && Math.abs(g.net) > 0.004 && g.stakeType && (
                            <span className={cn("num text-[13px]", g.net > 0 ? "text-yes" : "text-no")}>{minus(formatStake(isCountStake(g.stakeType) ? Math.round(g.net) : g.net, g.stakeType, true))}</span>
                          )}
                        </>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-3 border-y border-line py-5">
              <p className="text-[15px] font-medium">No bets with {them.username} yet</p>
              <p className="mt-1 text-[13px] text-ink-2">Post a line and send it. It lands here once you two take opposite sides.</p>
            </div>
          )}
          {history.length > 40 && <p className="mt-2 text-[13px] text-ink-3">Showing the latest 40.</p>}
        </section>
      </div>
    </div>
  );
}
