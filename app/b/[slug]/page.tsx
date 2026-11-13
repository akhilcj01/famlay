import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetBoard, type BoardMarket } from "@/components/BetBoard";
import { Celebrate } from "@/components/Celebrate";
import { DebtList } from "@/components/DebtList";
import { LinePanel } from "@/components/LinePanel";
import { Live } from "@/components/Live";
import { SettlePanel, type ProposalView } from "@/components/SettlePanel";
import { ShareBar } from "@/components/ShareBar";
import { StakeNumber } from "@/components/StakeNumber";
import { Avatar, Card, Pill, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { CLOSED_LINE_STATUSES, canUnmarkPaid, participantsOf } from "@/lib/bets";
import { categoryLabel } from "@/lib/categories";
import { prisma } from "@/lib/db";
import { sparkPoints } from "@/lib/odds/live";
import type { Research } from "@/lib/odds/types";
import { tallyVotes, type VoteChoice } from "@/lib/votes";
import { STAKES, formatStake, type StakeType } from "@/lib/stakes";
import { oddsSourceLabel, storedOddsSource } from "@/lib/odds/source";
import { betCardPath, shareMetadata, SHARE_ROBOTS } from "@/lib/og";
import { absoluteUrl, appUrl } from "@/lib/url";
import { safeJson, timeAgo } from "@/lib/util";

export const dynamic = "force-dynamic";

async function load(slug: string) {
  return prisma.bet.findUnique({
    where: { slug },
    include: {
      creator: true,
      group: true,
      markets: {
        where: { status: { notIn: CLOSED_LINE_STATUSES } },
        orderBy: { sort: "asc" },
        include: {
          proposer: { select: { username: true } },
          setBy: { select: { username: true } },
          outcomes: { orderBy: { sort: "asc" }, include: { ticks: { orderBy: { createdAt: "asc" }, select: { prob: true }, take: 200 } } },
          picks: { include: { user: { select: { id: true, username: true, emoji: true } } }, orderBy: { createdAt: "asc" } },
        },
      },
      transfers: { include: { from: { select: { id: true, username: true, emoji: true } }, to: { select: { id: true, username: true, emoji: true } } } },
      proposals: {
        where: { status: "OPEN" },
        include: { proposer: { select: { username: true } }, votes: { include: { user: { select: { username: true, emoji: true } } } } },
        take: 1,
      },
    },
  });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const bet = await prisma.bet.findUnique({ where: { slug }, select: { title: true, status: true, updatedAt: true } });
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

const SOURCE_LABEL: Record<string, string> = {
  math: "🧮 Math model",
  "research+math": "🔎 AI research + math",
  ai: "✨ AI lines",
  "ai+web": "🔎 AI + web reference odds",
};

export default async function BetPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ new?: string }> }) {
  const { slug } = await params;
  const { new: isNew } = await searchParams;
  const [bet, me, shareUrl] = await Promise.all([load(slug), getCurrentUser(), absoluteUrl(`/b/${slug}`)]);
  if (!bet) notFound();

  const why = safeJson<string[]>(bet.why, []);
  const research = safeJson<Research | null>(bet.research, null);
  const stake = STAKES[bet.stakeType as StakeType];
  const open = bet.status === "OPEN";
  const isCreator = me?.id === bet.creatorId;

  const active = bet.markets.filter((m) => m.status === "ACTIVE");
  const markets: BoardMarket[] = active.map((m) => ({
    id: m.id,
    label: m.label,
    result: m.result,
    addedBy: m.proposerId && m.proposerId !== bet.creatorId ? m.proposer?.username : null,
    ...(() => {
      const { source, setBy } = storedOddsSource(m);
      return { oddsSource: source, setBy, oddsLabel: oddsSourceLabel(source, setBy) };
    })(),
    myOutcomeId: m.picks.find((p) => p.userId === me?.id)?.outcomeId ?? null,
    outcomes: m.outcomes.map((o) => ({
      id: o.id,
      key: o.key,
      label: o.label,
      prob: o.prob,
      odds: o.odds,
      history: sparkPoints(o.ticks.map((t) => t.prob)),
      pickers: m.picks.filter((p) => p.outcomeId === o.id).map((p) => ({ id: p.user.id, emoji: p.user.emoji, username: p.user.username })),
    })),
  }));
  const pendingLines = bet.markets
    .filter((m) => m.status === "PROPOSED")
    .map((m) => ({
      id: m.id,
      label: m.label,
      kind: m.kind,
      line: m.line,
      proposer: m.proposer?.username ?? "someone",
      mine: !!me && m.proposerId === me.id,
      outcomes: m.outcomes.map((o) => ({ label: o.label, odds: o.odds, prob: o.prob })),
    }));
  const participantIds = participantsOf(bet);
  const isParticipant = !!me && participantIds.includes(me.id);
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
        votes: op.votes.map((v) => ({ username: v.user.username, emoji: v.user.emoji, vote: v.vote, reason: v.reason })),
      }
    : null;

  const myPicks = bet.markets.flatMap((m) => m.picks.filter((p) => p.userId === me?.id));
  const myNet = myPicks.reduce((s, p) => s + p.net, 0);
  const iWon = bet.status === "SETTLED" && myPicks.some((p) => p.result === "WIN");
  const participants = new Map<string, { emoji: string; username: string; net: number; w: number; l: number }>();
  for (const m of bet.markets)
    for (const p of m.picks) {
      const e = participants.get(p.userId) ?? { emoji: p.user.emoji, username: p.user.username, net: 0, w: 0, l: 0 };
      e.net += p.net;
      if (p.result === "WIN") e.w++;
      if (p.result === "LOSS") e.l++;
      participants.set(p.userId, e);
    }

  return (
    <div>
      <Live topic={`bet:${bet.slug}`} />
      <Celebrate betId={bet.id} userId={me?.id ?? null} settledAt={bet.settledAt?.toISOString() ?? null} won={iWon} net={myNet} stakeType={bet.stakeType} />

      <div className="flex flex-wrap items-center gap-1.5">
        <Pill>{categoryLabel(bet.category)}</Pill>
        <Pill tone="gold">
          {stake?.emoji} {formatStake(bet.stakeAmount, bet.stakeType)} / pick
        </Pill>
        {open ? (
          <Pill tone="yes">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yes" /> Open
          </Pill>
        ) : (
          <Pill>{bet.status === "VOID" ? "Voided" : "Settled"}</Pill>
        )}
        {bet.settleMode === "VOTE" && <Pill>🗳 Group vote</Pill>}
        {bet.disputed && <Pill tone="no">⚠️ Disputed</Pill>}
      </div>
      <h1 className="mt-3 text-[26px] font-black leading-tight tracking-tight">{bet.title}</h1>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-mute">
        <Avatar emoji={bet.creator.emoji} size="sm" className="!h-5 !w-5 !text-[10px]" />
        <Link href={`/u/${encodeURIComponent(bet.creator.username)}`} className="font-semibold text-ink/80">
          {bet.creator.username}
        </Link>
        · {timeAgo(bet.createdAt)}
        {bet.group && (
          <>
            {" "}
            ·{" "}
            <Link href={`/groups/${bet.group.id}`} className="font-semibold text-ink/80">
              {bet.group.emoji} {bet.group.name}
            </Link>
          </>
        )}
      </p>

      {bet.status === "SETTLED" && myPicks.length > 0 && (
        <Card className={`mt-4 p-4 ${myNet > 0 ? "border-yes/40" : myNet < 0 ? "border-no/40" : ""}`}>
          <p className="text-[11px] uppercase tracking-widest text-mute">Your result</p>
          <StakeNumber amount={myNet} type={bet.stakeType} className="text-3xl font-black" />
          <p className="mt-0.5 text-xs text-mute">
            {myPicks.filter((p) => p.result === "WIN").length}W · {myPicks.filter((p) => p.result === "LOSS").length}L
            {myPicks.some((p) => p.result === "PUSH") ? ` · ${myPicks.filter((p) => p.result === "PUSH").length}P` : ""}
          </p>
        </Card>
      )}

      <div className="mt-4">
        <ShareBar url={shareUrl} title={bet.title} imageUrl={betCardPath(slug, bet)} highlight={isNew === "1"} />
      </div>

      <SectionTitle>{open ? "Tap a side, then lock it in" : "Markets"}</SectionTitle>
      <BetBoard markets={markets} open={open} loggedIn={!!me} stakeType={bet.stakeType} stakeAmount={bet.stakeAmount} slug={bet.slug} />

      <LinePanel
        betId={bet.id}
        vig={bet.vig}
        open={open}
        isCreator={isCreator}
        lineMode={bet.lineMode}
        pending={pendingLines}
        loggedIn={!!me}
        slug={bet.slug}
      />

      <div className="mt-4">
        <SettlePanel
          betId={bet.id}
          mode={bet.settleMode}
          status={bet.status}
          isCreator={isCreator}
          isParticipant={isParticipant}
          disputed={bet.disputed}
          canReopen={!bet.transfers.some((t) => t.paidAt)}
          markets={active.map((m) => ({ id: m.id, label: m.label, outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label })) }))}
          proposal={proposal}
        />
      </div>

      <SectionTitle>Why these odds</SectionTitle>
      <Card className="p-4">
        <div className="mb-2.5 flex items-center gap-2">
          <Pill tone={bet.source === "math" ? "mute" : "yes"}>{SOURCE_LABEL[bet.source] ?? "🧮 Math model"}</Pill>
          {bet.vig > 0 && <Pill>{(bet.vig * 100).toFixed(1)}% vig</Pill>}
        </div>
        <ul className="space-y-2 text-[13px] leading-relaxed text-ink/85">
          {why.map((w, i) => (
            <li key={i} className="flex gap-2">
              <span className="text-yes">›</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>
        {research?.sources?.length ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {research.sources.map((s) => (
              <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="max-w-full truncate rounded-md bg-panel-2 px-2 py-1 text-[11px] text-mute hover:text-ink">
                ↗ {s.title || new URL(s.url).hostname}
              </a>
            ))}
          </div>
        ) : null}
      </Card>

      {participants.size > 0 && (
        <>
          <SectionTitle>Who&apos;s in · {participants.size}</SectionTitle>
          <div className="divide-y divide-line rounded-2xl border border-line bg-panel">
            {[...participants.entries()]
              .sort((a, b) => b[1].net - a[1].net)
              .map(([id, p]) => (
                <Link key={id} href={`/u/${encodeURIComponent(p.username)}`} className="flex items-center gap-3 px-3.5 py-2.5">
                  <Avatar emoji={p.emoji} size="sm" />
                  <span className="flex-1 text-sm font-semibold">{p.username}</span>
                  {bet.status === "SETTLED" ? (
                    <span className="flex items-center gap-3">
                      <span className="num text-xs text-mute">
                        {p.w}-{p.l}
                      </span>
                      <StakeNumber amount={p.net} type={bet.stakeType} className="text-sm font-bold" />
                    </span>
                  ) : (
                    <span className="text-xs text-mute">locked</span>
                  )}
                </Link>
              ))}
          </div>
        </>
      )}

      {bet.transfers.length > 0 && (
        <>
          <SectionTitle>Settle up</SectionTitle>
          <DebtList
            meId={me?.id ?? null}
            debts={bet.transfers.map((t) => ({
              id: t.id,
              amount: t.amount,
              stakeType: t.stakeType,
              paidAt: t.paidAt?.toISOString() ?? null,
              canUnmark: canUnmarkPaid(t, me?.id),
              from: t.from,
              to: t.to,
            }))}
          />
          <p className="mt-2 text-[11px] text-mute">{APP.name} never moves money. Pay each other however you like, then tap “Mark paid”.</p>
        </>
      )}
    </div>
  );
}
