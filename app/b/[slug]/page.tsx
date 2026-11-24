import { CaretLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetBoard } from "@/components/BetBoard";
import { Celebrate } from "@/components/Celebrate";
import { DebtList } from "@/components/DebtList";
import { InviteLanding, type InviteHold } from "@/components/invite/InviteLanding";
import { InviteClosed, InviteLocked } from "@/components/invite/InviteStates";
import type { PendingLine } from "@/components/LinePanel";
import { Live } from "@/components/Live";
import { AskBox } from "@/components/advisor/AskBox";
import { BookPrices, type BookPriceRow } from "@/components/market/BookPrices";
import { GameSync } from "@/components/market/GameSync";
import { LiveUpdates } from "@/components/market/LiveUpdates";
import { LeadMomentGate } from "@/components/lead/LeadMoment";
import { Monogram } from "@/components/market/Monogram";
import { SlipIdle } from "@/components/market/SlipIdle";
import type { MarketView } from "@/components/market/types";
import { SettlePanel, type ProposalView } from "@/components/SettlePanel";
import { JustPosted, ShareButton } from "@/components/ShareBar";
import { booksAccessOf, getCurrentUser, regionOf } from "@/lib/auth";
import { APP } from "@/lib/config";
import { betAmounts, loadBetPage } from "@/lib/bet-share-data";
import { canSwitchStakeToPoints, canUnmarkPaid, participantsOf } from "@/lib/bets";
import { templateHref } from "@/lib/catalog-bet";
import { coldStartIdeas } from "@/lib/cold-start";
import { bookPriceRows } from "@/lib/books/rows";
import { prisma } from "@/lib/db";
import { readHoldNonceHash } from "@/lib/hold-cookie";
import { lineHistory, stamp } from "@/lib/line-history";
import { ensureShareToken, holdStateFor, resolveInviter, tokenMatches } from "@/lib/invite";
import { betSideNames, canSeeAmounts, categoryText, fmtOdds, fmtSideLabel, minus, settleRuleText, shortDate, sourceTagLabel, stakeSummary, streakText } from "@/lib/market-view";
import { MAX_LINE_UPDATES } from "@/lib/live-math";
import { sparkPoints } from "@/lib/odds/live";
import { storedOddsSource } from "@/lib/odds/source";
import type { Research } from "@/lib/odds/types";
import { betCardPath, shareMetadata, SHARE_ROBOTS } from "@/lib/og";
import { legSetKey, parseLegs } from "@/lib/parlay";
import { IOU_DISCLAIMER, STAKES, formatStake, isIouStake, isStakeType } from "@/lib/stakes";
import { leadMomentsFor } from "@/lib/rivalry-load";
import { myBetResult } from "@/lib/result-view";
import { rivalStreaksFor, streakLabel } from "@/lib/stats";
import { absoluteUrl, appUrl } from "@/lib/url";
import { cn, safeJson, timeAgo } from "@/lib/util";
import { tallyVotes, type VoteChoice } from "@/lib/votes";

export const dynamic = "force-dynamic";

type SP = { new?: string; pick?: string; s?: string | string[]; i?: string | string[]; in?: string };
/** The invite token, if the URL carries one (`?s=`). "" for a malformed repeat, undefined for none. */
const inviteToken = (sp: SP) => (sp.s === undefined ? undefined : typeof sp.s === "string" ? sp.s : "");
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : null);

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SP> }): Promise<Metadata> {
  const { slug } = await params;
  const token = inviteToken(await searchParams);
  const bet = await prisma.bet.findUnique({ where: { slug }, select: { title: true, status: true, updatedAt: true, shareToken: true } });
  // A dead invite link says nothing about the bet (or whether the slug exists).
  if (token !== undefined && (!bet || !tokenMatches(bet.shareToken, token))) return { title: "This link is closed", robots: SHARE_ROBOTS };
  if (!bet) return { title: "Bet not found", robots: SHARE_ROBOTS };
  const done = bet.status === "SETTLED" || bet.status === "VOID";
  return shareMetadata({
    base: await appUrl(),
    path: `/b/${slug}`,
    title: bet.title.length > 60 ? `${bet.title.slice(0, 59).trimEnd()}…` : bet.title,
    description: done ? `See how it landed on ${APP.name}` : `Pick a side on ${APP.name}`,
    image: { path: betCardPath(slug, bet), alt: `${done ? "Result card" : "Bet card"}: ${bet.title.slice(0, 100)}` },
  });
}

/** "AJ, Rishi and TJ" */
function names(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** Stake type only, never an amount (invite landing, §4.12). */
function inviteStake(stakeType: string): { chip: string; iou: string | null } {
  if (!isStakeType(stakeType) || stakeType === "POINTS") return { chip: "For bragging rights", iou: null };
  return { chip: STAKES[stakeType].label, iou: isIouStake(stakeType) ? IOU_DISCLAIMER : null };
}

/** The Live section is an extra on the page: if its read fails, the bet still renders (with no updates). */
async function lineUpdatesFor(betId: string) {
  try {
    return await prisma.lineUpdate.findMany({
      where: { betId },
      orderBy: { createdAt: "asc" },
      take: MAX_LINE_UPDATES,
      select: { id: true, text: true, summary: true, source: true, createdAt: true, user: { select: { id: true, username: true } } },
    });
  } catch (e) {
    console.warn("[bet] live updates unavailable:", e instanceof Error ? e.message : e);
    return [];
  }
}

export default async function BetPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<SP> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { new: isNew, pick } = sp;
  const token = inviteToken(sp);
  const [bet, me] = await Promise.all([loadBetPage(prisma, slug), getCurrentUser()]);
  // Invite link (R13): a bad, rotated or missing token -- or an unknown slug -- is one closed state.
  if (token !== undefined && (!bet || !tokenMatches(bet.shareToken, token))) return <InviteClosed signedIn={!!me} />;
  if (!bet) notFound();
  const invite = token !== undefined;

  const why = safeJson<string[]>(bet.why, []);
  const research = safeJson<Research | null>(bet.research, null);
  const open = bet.status === "OPEN";
  const isCreator = me?.id === bet.creatorId;
  const creatorName = bet.creator.username;

  const participantIds = participantsOf(bet);
  const groupMember = me && bet.groupId ? await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: me.id, groupId: bet.groupId } }, select: { userId: true } }) : null;
  /**
   * §4.6 (P1 3f37507): amounts only for people with a pick, and the creator when they're a side (picked,
   * or named as one). A refereeing creator, the bet's group, and link visitors see the bet and its sides, not amounts.
   */
  const insider = canSeeAmounts({
    viewerId: me?.id,
    creatorId: bet.creatorId,
    pickerIds: bet.markets.flatMap((m) => m.picks.map((p) => p.userId)),
    creatorName: bet.creator.username,
    viewerName: me?.username,
    sides: betSideNames(bet.input, bet.markets.flatMap((m) => m.outcomes.map((o) => o.label))),
  });
  const isParticipant = !!me && participantIds.includes(me.id);
  // Stake, nets and transfer amounts are read only for insiders; everyone else's page never has them.
  const amounts = insider ? await betAmounts(prisma, bet.id) : null;

  // Share links carry the invite token (+ who shared it) for people on the bet and the bet's group; a
  // visitor who came in on a valid token can forward it, but without an inviter.
  const canInvite = insider || !!groupMember;
  const shareToken = canInvite ? await ensureShareToken(prisma, bet.id) : invite ? token : null;
  const shareUrl = await absoluteUrl(shareToken ? `/b/${slug}?s=${shareToken}${canInvite && me ? `&i=${encodeURIComponent(me.username)}` : ""}` : `/b/${slug}`);

  const active = bet.markets.filter((m) => m.status === "ACTIVE");
  const offeredById: Record<string, string> = {};
  const markets: MarketView[] = active.map((m) => {
    const { source, setBy } = storedOddsSource(m);
    const offered = m.proposerId && m.proposerId !== bet.creatorId ? (m.proposer?.username ?? null) : null;
    if (offered && m.proposerId) offeredById[m.id] = m.proposerId;
    const mine = m.picks.find((p) => p.userId === me?.id);
    // A parlay rides on other lines of this bet: it names them, and it settles from them, not by hand.
    const legs = parseLegs(m.legs);
    const parlay = legs
      ? {
          legKey: legSetKey(legs),
          legs: legs.flatMap((l) => {
            const leg = active.find((x) => x.key === l.key);
            const side = leg?.outcomes.find((o) => o.key === l.outcome);
            return leg && side ? [{ marketLabel: leg.label, outcomeLabel: side.label, kind: leg.kind }] : [];
          }),
        }
      : null;
    return {
      id: m.id,
      key: m.key,
      label: m.label,
      kind: m.kind,
      line: m.line,
      result: m.result,
      sourceTag: parlay ? (m.setBy?.username ? `Parlay by ${m.setBy.username}` : "Parlay") : sourceTagLabel(source, setBy),
      offeredBy: offered,
      parlay,
      rule: parlay ? "Settles on its legs: every leg has to hit. A voided leg makes it a push." : settleRuleText({ kind: m.kind, line: m.line, outcomes: m.outcomes }, bet.settleMode, creatorName),
      myOutcomeId: mine?.outcomeId ?? null,
      myOdds: mine?.odds ?? null,
      picks: m.picks.map((p) => ({ outcomeId: p.outcomeId, odds: p.odds, user: p.user })),
      outcomes: m.outcomes.map((o) => ({
        id: o.id,
        key: o.key,
        label: o.label,
        prob: o.prob,
        odds: o.odds,
        history: sparkPoints(o.ticks.map((t) => t.prob)),
        pickers: m.picks.filter((p) => p.outcomeId === o.id).map((p) => p.user),
      })),
    };
  });

  // ---- Invite landing (DIRECTION §4.12 A) ----
  let inviteBoard: { token: string; oneTap: boolean; expired: boolean; heldOutcomeId: string | null } | null = null;
  if (invite && token) {
    const activeMarkets = bet.markets.filter((m) => m.status === "ACTIVE");
    // State 5: locked before you joined. Never a pick; share-safe names and sides only.
    if (!open && !isParticipant && !isCreator) {
      const seen = new Set<string>();
      const takers = activeMarkets.flatMap((m) =>
        m.picks
          .filter((p) => (seen.has(p.userId) ? false : (seen.add(p.userId), true)))
          .map((p) => ({ id: p.user.id, username: p.user.username, side: fmtSideLabel(m.outcomes.find((o) => o.id === p.outcomeId)?.label ?? "a side") })),
      );
      const idea = coldStartIdeas({ inviteCategory: bet.category, count: 3 })[0];
      const compose = idea ? templateHref(idea.id) : "/new";
      return (
        <InviteLocked
          title={bet.title}
          takers={takers}
          makeHref={me ? compose : `/welcome?mode=signup&next=${encodeURIComponent(compose)}`}
          resultHref={bet.status === "SETTLED" ? `/b/${slug}` : null}
          signedIn={!!me}
        />
      );
    }
    const held = await holdStateFor(prisma, { betId: bet.id, shareToken: token, nonceHash: await readHoldNonceHash() });
    if (!me && open && markets[0]) {
      // States 1-4, logged out.
      const lead = markets[0];
      const inviterName = one(sp.i);
      const inviter = await resolveInviter(prisma, bet, inviterName);
      const notes: Record<string, string> = {};
      for (const o of lead.outcomes) {
        const byInviter = inviter && o.pickers.some((p) => p.id === inviter.id);
        if (byInviter) notes[o.id] = `${inviter.username} took ${fmtSideLabel(o.label)}`;
        else if (o.pickers.length) notes[o.id] = `${o.pickers.length} already on this side`;
      }
      const stake = inviteStake(bet.stakeType);
      const initialHold: InviteHold =
        held.state === "held" && held.hold.marketId === lead.id
          ? { state: "held", holdId: held.hold.id, outcomeId: held.hold.outcomeId, expiresAt: held.hold.expiresAt.toISOString() }
          : held.state === "expired"
            ? { state: "expired" }
            : { state: "pick" };
      return (
        <InviteLanding
          slug={slug}
          token={token}
          inviter={inviter}
          inviterParam={inviter ? inviterName : null}
          title={bet.title}
          stakeChip={stake.chip}
          iouNote={stake.iou}
          market={lead}
          notes={notes}
          moreLines={markets.length - 1}
          initialHold={initialHold}
          serverNow={Date.now()}
        />
      );
    }
    // State 6: signed in. The standard D2 page; with no pick yet, one tap locks.
    const hasPick = bet.markets.some((m) => m.picks.some((p) => p.userId === me?.id));
    inviteBoard = {
      token,
      oneTap: !!me && open && !isCreator && !hasPick,
      expired: held.state === "expired" && !hasPick && open,
      heldOutcomeId: held.state === "held" && !hasPick ? held.hold.outcomeId : null,
    };
  }
  const joinedMarket = sp.in === "1" ? markets.find((m) => m.myOutcomeId) : undefined;
  const joinedSide = joinedMarket?.outcomes.find((o) => o.id === joinedMarket.myOutcomeId)?.label;
  const offerGroup = isCreator && !bet.groupId && me ? (await prisma.groupMember.count({ where: { userId: me.id } })) === 0 : false;

  const pendingLines: PendingLine[] = bet.markets
    .filter((m) => m.status === "PROPOSED")
    .map((m) => ({
      id: m.id,
      label: m.label,
      kind: m.kind,
      line: m.line,
      proposer: m.proposer?.username ?? "someone",
      proposerId: m.proposerId,
      mine: !!me && m.proposerId === me.id,
      outcomes: m.outcomes.map((o) => ({ label: o.label, odds: o.odds, prob: o.prob })),
    }));

  const op = bet.proposals[0];
  const proposal: ProposalView | null = op
    ? {
        id: op.id,
        proposer: op.proposer.username,
        results: safeJson<Record<string, string>>(op.results, {}),
        tally: tallyVotes(
          participantIds,
          op.votes.map((v) => ({ userId: v.userId, vote: v.vote as VoteChoice })),
        ),
        myVote: (op.votes.find((v) => v.userId === me?.id)?.vote as ProposalView["myVote"]) ?? null,
        votes: op.votes.map((v) => ({ username: v.user.username, userId: v.user.id, vote: v.vote, reason: v.reason })),
      }
    : null;

  const myPicks = bet.markets.flatMap((m) => m.picks.filter((p) => p.userId === me?.id));
  // "You called it" comes from the viewer's own picks and nets only (lib/result-view.ts).
  const mine = myBetResult(bet.status, myPicks, (id) => amounts?.pickNet.get(id) ?? 0);
  const myNet = mine.net;
  const iWon = mine.won;

  // Who's in: each person's picks with the price they locked (net only for insiders).
  const people = new Map<string, { username: string; net: number | null; picks: string[] }>();
  for (const m of bet.markets.filter((x) => x.status === "ACTIVE"))
    for (const p of m.picks) {
      const e = people.get(p.userId) ?? { username: p.user.username, net: amounts ? 0 : null, picks: [] };
      if (amounts) e.net = (e.net ?? 0) + (amounts.pickNet.get(p.id) ?? 0);
      const o = m.outcomes.find((x) => x.id === p.outcomeId);
      if (o) e.picks.push(`${fmtSideLabel(o.label)} at ${fmtOdds(p.odds)}`);
      people.set(p.userId, e);
    }

  // Rival streaks (cbet's rivalStreaks): only for people you've actually taken the other side against.
  const streaks = me ? new Map((await rivalStreaksFor(prisma, me.id)).map((s) => [s.opponentId, s])) : new Map();

  // Lead-change moment (§4.15 item 4): this settle put you ahead of (or level with) someone on the
  // bet. Same server seen flag as Home and the rivalry page, so it plays once per user, anywhere.
  // Only for people on the bet; the moment carries records only, never an amount.
  const moments =
    me && isParticipant && bet.status === "SETTLED"
      ? await leadMomentsFor(prisma, me, { friendIds: participantIds.filter((id) => id !== me.id), betId: bet.id, base: await appUrl(), limit: 1 }).catch(() => [])
      : [];

  const others = [...people.entries()].filter(([id]) => id !== me?.id).map(([, p]) => p.username);
  const audience = bet.group ? bet.group.name : others.length ? names(others.slice(0, 3).concat(others.length > 3 ? [`${others.length - 3} more`] : [])) : "Anyone with the link";

  const paidBy = bet.transfers.find((t) => t.paidAt);
  const paidByName = paidBy ? (paidBy.paidById === paidBy.from.id ? paidBy.from.username : paidBy.paidById === paidBy.to.id ? paidBy.to.username : "Someone") : null;
  const reopenBlockedReason =
    paidBy && amounts
      ? `Can't reopen: ${paidByName} already marked ${minus(formatStake(amounts.transferAmount.get(paidBy.id) ?? 0, paidBy.stakeType))} paid. They'd need to undo it first (within 24h).`
      : null;

  // A custom stake's text rides with the amounts: insiders only (amounts is null for everyone else).
  const stakeLabel = stakeSummary(bet.stakeType, amounts?.stakeAmount ?? 0, !!amounts, undefined, amounts?.stakeLabel);

  // Desktop slip, idle (§4.7, §4.14): who's on each side of the lead market and its line history.
  const lead = active[0];
  let railIdle: React.ReactNode = null;
  if (lead && bet.status !== "VOID") {
    const leadTicks = await prisma.oddsTick.findMany({ where: { marketId: lead.id }, orderBy: { createdAt: "asc" }, select: { outcomeId: true, odds: true, prob: true, createdAt: true }, take: 400 });
    const h = lineHistory(
      lead.outcomes,
      leadTicks.map((t) => ({ ...t, at: t.createdAt })),
      lead.picks.map((p) => ({ outcomeId: p.outcomeId, username: p.user.username, at: p.createdAt })),
    );
    const tz = (me as { tz?: string | null } | null)?.tz ?? null;
    railIdle = (
      <SlipIdle
        market={lead.label.trim() === bet.title.trim() ? null : lead.label}
        sides={h.sides}
        moves={h.moves.map((m) => ({ ...m, when: stamp(m.at, tz) }))}
        roster={lead.outcomes.map((o) => ({
          id: o.id,
          label: fmtSideLabel(o.label),
          prob: o.prob,
          // §4.6: each person's stake only for viewers inside the bet.
          people: lead.picks
            .filter((p) => p.outcomeId === o.id)
            .map((p) => ({ id: p.user.id, username: p.user.id === me?.id ? "You" : p.user.username, amount: amounts ? minus(formatStake(amounts.pickStake.get(p.id) ?? 0, bet.stakeType)) : null })),
        }))}
      />
    );
  }
  const imageUrl = betCardPath(slug, bet);

  const header = (
    <>
      <div className="-mx-2 flex items-center justify-between">
        <Link href="/" className="press grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Back">
          <CaretLeftIcon size={20} />
        </Link>
        <ShareButton url={shareUrl} title={bet.title} imageUrl={imageUrl} betId={bet.id} canReset={isCreator} offerGroup={offerGroup} defaultGroupName={me ? `${me.username.slice(0, 31)}'s group` : ""} />
      </div>
      {isNew === "1" && isCreator && <JustPosted url={shareUrl} title={bet.title} imageUrl={imageUrl} betId={bet.id} offerGroup={offerGroup} defaultGroupName={me ? `${me.username.slice(0, 31)}'s group` : ""} />}

      {/* Status is a dot plus a word. "Open" in sentence case so it never collides with the "Live" odds-source tag. */}
      <p className="mt-3 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-5 text-ink-3">
        {open ? (
          <span className="flex items-center gap-1.5 text-ink">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-yes" aria-hidden />
            Open
          </span>
        ) : bet.status === "VOID" ? (
          <span className="flex items-center gap-1.5 text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink-3" aria-hidden />
            Void
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink-3" aria-hidden />
            Settled{bet.settledAt ? ` · ${shortDate(bet.settledAt)}` : ""}
          </span>
        )}
        <span aria-hidden>·</span>
        <span>{categoryText(bet.category)}</span>
        {bet.settleMode === "VOTE" && (
          <>
            <span aria-hidden>·</span>
            <span>Group vote</span>
          </>
        )}
      </p>

      <h1 className="mt-2 title-lg text-balance">{bet.title}</h1>
      <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-ink-3">
        <Monogram id={bet.creator.id} name={creatorName} size={20} />
        <Link href={`/u/${encodeURIComponent(creatorName)}`} className="text-ink-2 hover:text-ink">
          {creatorName}
        </Link>
        <span>set the line · {timeAgo(bet.createdAt)}</span>
        {bet.group && (
          <>
            <span aria-hidden>·</span>
            {/* Only members get the group's link: its id must not reach people outside the group. */}
            {groupMember ? (
              <Link href={`/groups/${bet.group.id}`} className="hover:text-ink">
                {bet.group.name}
              </Link>
            ) : (
              <span>{bet.group.name}</span>
            )}
          </>
        )}
      </p>
      <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="inline-flex h-6 items-center rounded-full border border-line px-2.5 text-[12px] text-ink-2">{stakeLabel}</span>
        {insider && isIouStake(bet.stakeType) && <span className="text-[12px] text-ink-3">{IOU_DISCLAIMER}</span>}
      </p>

      {bet.status === "VOID" && <p className="mt-4 text-[13px] text-ink-2">Voided by {creatorName} · nothing changed hands</p>}

      {/* In the page flow under the meta line: the celebration never covers the header. */}
      {bet.status === "SETTLED" && myPicks.length > 0 && (
        <div className="mt-7">
          <Celebrate
            betId={bet.id}
            userId={me?.id ?? null}
            settledAt={bet.settledAt?.toISOString() ?? null}
            won={iWon}
            net={myNet}
            stakeType={bet.stakeType}
            record={mine.record}
          />
        </div>
      )}
    </>
  );

  // Side monograms: a side named after someone this page already names takes that person's color.
  const personIds: Record<string, string> = {};
  const known = [bet.creator, ...(me ? [{ id: me.id, username: me.username }] : []), ...bet.markets.flatMap((m) => m.picks.map((p) => p.user))];
  for (const u of known) personIds[u.username.trim().toLowerCase()] = u.id;

  const debts = (amounts ? bet.transfers : []).map((t) => ({
    id: t.id,
    amount: amounts?.transferAmount.get(t.id) ?? 0,
    stakeType: t.stakeType,
    label: amounts?.stakeLabel ?? null,
    paidAt: t.paidAt?.toISOString() ?? null,
    canUnmark: canUnmarkPaid(t, me?.id),
    from: t.from,
    to: t.to,
  }));

  // Live updates: shown to anyone who can see the lines; posted by the creator, anyone with a pick, or the bet's group.
  const updates = await lineUpdatesFor(bet.id);
  const canPostUpdate = open && !!me && (isCreator || isParticipant || !!groupMember);

  // What the sportsbooks pay on the real game this bet follows (signed-in viewers, open bets, key set).
  // Sportsbook prices and the advisor are for 21 and over; the bet itself is open to everyone on it.
  const books21 = open && !!me && !!bet.gameRef && (await booksAccessOf(me.id)) === "yes";
  const bookRows: { rows: BookPriceRow[]; asOf: string } | null = books21 ? await bookPriceRows(bet.gameRef as string, await regionOf(me?.id)) : null;

  const sectionLabel = "text-[13px] leading-5 text-ink-3";
  const handSet = why.some((w) => /\bby hand\b/i.test(w)) || !!markets[0]?.sourceTag?.startsWith("Set by");
  const after = (
    <>
      {open && !!me && !!bet.gameRef && <GameSync betId={bet.id} />}
      {bookRows && <BookPrices rows={bookRows.rows} asOf={bookRows.asOf} />}
      {books21 && (
        <section className="mt-6 border-t border-line pt-5" aria-label="Ask about this game">
          <h2 className={`${sectionLabel} mb-2`}>Ask about this game</h2>
          <AskBox gameRef={bet.gameRef} examples={["Ask anything about this game", "Who is more likely to win from here?", "Is the over a good price right now?", "What has happened lately?"]} />
        </section>
      )}
      {((open && (canPostUpdate || updates.length > 0)) || (!open && updates.length > 0)) && (
        <section className="mt-6 border-t border-line pt-5" aria-label="Live updates">
          <h2 className={sectionLabel}>
            Live <span className="num">{updates.length || ""}</span>
          </h2>
          <LiveUpdates
            betId={bet.id}
            updates={updates.map((u) => ({ id: u.id, text: u.text, summary: u.summary, feed: u.source === "feed", createdAt: u.createdAt.toISOString(), user: u.user }))}
            canPost={canPostUpdate}
            open={open}
            left={MAX_LINE_UPDATES - updates.filter((u) => u.source !== "feed").length}
            meId={me?.id ?? null}
          />
        </section>
      )}

      {/* A line the creator set by hand needs no explaining; one Famlay priced says what it went on. */}
      {why.length > 0 && !handSet && (
        <section className="mt-6 border-t border-line pt-5">
          <h2 className={sectionLabel}>How Famlay priced it</h2>
          <details className="group mt-2">
            <summary className="flex cursor-pointer list-none items-start gap-3 text-[15px] leading-[1.5] text-ink-2 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 flex-1 group-open:text-ink">{why[0]}</span>
              {why.length > 1 && <span className="shrink-0 text-[13px] leading-[22px] text-ink-3 group-open:hidden">More</span>}
            </summary>
            {why.length > 1 && (
              <ul className="mt-2 space-y-1.5 text-[15px] leading-[1.5] text-ink-2">
                {why.slice(1).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            {research?.sources?.length ? (
              <ul className="mt-3 space-y-1">
                {research.sources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink">
                      {s.title || new URL(s.url).hostname}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </details>
        </section>
      )}

      {/* Empty, the faces on each side of the line already say nobody's in. */}
      {people.size > 0 && (
      <section className="mt-6 border-t border-line pt-5">
        <h2 className={sectionLabel}>
          Who&apos;s in <span className="num">{people.size}</span>
        </h2>
        {(
          <ul className="mt-1 divide-y divide-line">
            {[...people.entries()]
              // Outsiders get pick order: sorting by net would leak who came out ahead.
              .sort((a, b) => (a[1].net == null || b[1].net == null ? 0 : b[1].net - a[1].net))
              .map(([id, p]) => {
                const s = streaks.get(id);
                return (
                  <li key={id}>
                    <Link href={`/u/${encodeURIComponent(p.username)}`} className="press group/row flex min-h-14 items-center gap-3 py-2.5">
                      <Monogram id={id} name={p.username} size={32} />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-[15px] leading-5 group-hover/row:text-ink", id === me?.id ? "text-ink" : "text-ink-2")}>
                          {id === me?.id ? "You" : p.username}
                          {s && (
                            <span className="num ml-2 text-[13px] text-gold" title={streakLabel(s, p.username)}>
                              {streakText(s)}
                              <span className="sr-only"> ({streakLabel(s, p.username)})</span>
                            </span>
                          )}
                        </span>
                        <span className="num mt-0.5 block truncate text-[13px] text-ink-3">{p.picks.join(", ")}</span>
                      </span>
                      {bet.status === "SETTLED" && p.net != null && (
                        <span className={cn("num-md shrink-0", p.net > 0.004 ? "text-yes" : p.net < -0.004 ? "text-no" : "text-ink-2")}>{minus(formatStake(p.net, bet.stakeType, true))}</span>
                      )}
                    </Link>
                  </li>
                );
              })}
          </ul>
        )}
      </section>
      )}

      {amounts && debts.length > 0 && (
        <section className="mt-6 border-t border-line pt-5">
          <h2 className={sectionLabel}>Who owes who</h2>
          <DebtList meId={me?.id ?? null} debts={debts} />
          <p className="mt-3 text-[12px] leading-[1.5] text-ink-3">{APP.name} never moves money. Square up however you like, then mark it paid.</p>
        </section>
      )}

      {(open || bet.status === "SETTLED") && (isCreator || isParticipant || (bet.settleMode === "VOTE" && open)) && (
        <section className="mt-6 border-t border-line pt-5">
          {(isCreator || proposal) && <h2 className={cn(sectionLabel, "mb-3")}>{bet.status === "SETTLED" ? "Result" : proposal ? "Result vote" : "Settle"}</h2>}
          <SettlePanel
            betId={bet.id}
            mode={bet.settleMode}
            status={bet.status}
            isCreator={isCreator}
            isParticipant={isParticipant}
            disputed={bet.disputed}
            canReopen={!paidBy}
            reopenBlockedReason={insider ? reopenBlockedReason : null}
            markets={active.map((m) => ({ id: m.id, key: m.key, label: m.label, legs: parseLegs(m.legs), outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label })) }))}
            proposal={proposal}
          />
        </section>
      )}
    </>
  );

  return (
    <div className="bleed-desktop">
      <Live topic={`bet:${bet.slug}`} />
      {moments.length > 0 && <LeadMomentGate events={moments} delayMs={1400} />}
      <BetBoard
        markets={markets}
        offeredById={offeredById}
        pending={pendingLines}
        status={bet.status}
        loggedIn={!!me}
        meId={me?.id ?? null}
        slug={bet.slug}
        betId={bet.id}
        isCreator={isCreator}
        canSwitchStake={canSwitchStakeToPoints(bet, me?.id, bet.markets.flatMap((m) => m.picks.map((p) => p.userId)))}
        lineMode={bet.lineMode}
        creatorName={creatorName}
        audience={audience}
        stakeType={bet.stakeType}
        // Amounts reach the client only for viewers who may see them (§4.6); the slip shows "Stakes private" otherwise.
        stakeAmount={amounts?.stakeAmount ?? null}
        vig={bet.vig}
        stakeText={amounts?.stakeLabel ?? null}
        shareUrl={shareUrl}
        title={bet.title}
        imageUrl={imageUrl}
        initialPick={inviteBoard?.oneTap ? null : (pick ?? null)}
        invite={inviteBoard}
        initialToast={joinedSide ? `You're in on ${fmtSideLabel(joinedSide)}.` : null}
        before={header}
        after={after}
        railIdle={railIdle}
        personIds={personIds}
      />
    </div>
  );
}
