import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BetBoard, type BoardMarket } from "@/components/BetBoard";
import { Celebrate } from "@/components/Celebrate";
import { LiveRefresh } from "@/components/LiveRefresh";
import { SettlePanel } from "@/components/SettlePanel";
import { ShareBar } from "@/components/ShareBar";
import { StakeNumber } from "@/components/StakeNumber";
import { Avatar, Card, Pill, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import type { Research } from "@/lib/odds/types";
import { STAKES, formatStake, type StakeType } from "@/lib/stakes";
import { safeJson, timeAgo } from "@/lib/util";

export const dynamic = "force-dynamic";

async function load(slug: string) {
  return prisma.bet.findUnique({
    where: { slug },
    include: {
      creator: true,
      group: true,
      markets: {
        orderBy: { sort: "asc" },
        include: { outcomes: { orderBy: { sort: "asc" } }, picks: { include: { user: true }, orderBy: { createdAt: "asc" } } },
      },
      transfers: { include: { from: true, to: true } },
    },
  });
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const bet = await prisma.bet.findUnique({ where: { slug }, include: { creator: true } });
  if (!bet) return {};
  return {
    title: bet.title,
    description: `${bet.creator.username} wants you to pick a side on ${APP.name}.`,
    openGraph: { title: bet.title, description: `Pick a side on ${APP.name}` },
  };
}

const TEMPLATE_LABEL: Record<string, string> = {
  VIDEO_GAME: "🎮 Video game",
  SHOOTING: "🏀 Shooting challenge",
  H2H: "🥊 Head-to-head",
  CUSTOM: "✨ Custom",
};

export default async function BetPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ new?: string }> }) {
  const { slug } = await params;
  const { new: isNew } = await searchParams;
  const [bet, me] = await Promise.all([load(slug), getCurrentUser()]);
  if (!bet) notFound();

  const why = safeJson<string[]>(bet.why, []);
  const research = safeJson<Research | null>(bet.research, null);
  const stake = STAKES[bet.stakeType as StakeType];
  const open = bet.status === "OPEN";
  const isCreator = me?.id === bet.creatorId;

  const markets: BoardMarket[] = bet.markets.map((m) => ({
    id: m.id,
    label: m.label,
    result: m.result,
    myOutcomeId: m.picks.find((p) => p.userId === me?.id)?.outcomeId ?? null,
    outcomes: m.outcomes.map((o) => ({
      id: o.id,
      key: o.key,
      label: o.label,
      prob: o.prob,
      odds: o.odds,
      pickers: m.picks.filter((p) => p.outcomeId === o.id).map((p) => ({ id: p.user.id, emoji: p.user.emoji, username: p.user.username })),
    })),
  }));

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
      {open && <LiveRefresh interval={4000} />}
      <Celebrate betId={bet.id} won={iWon} net={myNet} stakeType={bet.stakeType} />

      <div className="flex flex-wrap items-center gap-1.5">
        <Pill>{TEMPLATE_LABEL[bet.template] ?? bet.template}</Pill>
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
        <ShareBar path={`/b/${bet.slug}`} title={bet.title} highlight={isNew === "1"} />
      </div>

      <SectionTitle>{open ? "Tap a side, then lock it in" : "Markets"}</SectionTitle>
      <BetBoard markets={markets} open={open} loggedIn={!!me} stakeType={bet.stakeType} stakeAmount={bet.stakeAmount} slug={bet.slug} />

      {open && isCreator && (
        <div className="mt-4">
          <SettlePanel
            betId={bet.id}
            markets={bet.markets.map((m) => ({ id: m.id, label: m.label, outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label })) }))}
          />
        </div>
      )}

      <SectionTitle>Why these odds</SectionTitle>
      <Card className="p-4">
        <div className="mb-2.5 flex items-center gap-2">
          <Pill tone={bet.source === "research+math" ? "yes" : "mute"}>{bet.source === "research+math" ? "🔎 AI research + math" : "🧮 Math model"}</Pill>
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
          <div className="space-y-1.5">
            {bet.transfers.map((t) => (
              <div key={t.id} className="flex items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-sm">
                <span>{t.from.emoji}</span>
                <span className="font-semibold">{t.from.username}</span>
                <span className="text-mute">owes</span>
                <span>{t.to.emoji}</span>
                <span className="font-semibold">{t.to.username}</span>
                <span className="num ml-auto font-bold text-gold">{formatStake(t.amount, t.stakeType)}</span>
              </div>
            ))}
          </div>
          {bet.stakeType === "MONEY" && <p className="mt-2 text-[11px] text-mute">{APP.name} only tracks money — settle up however you like.</p>}
        </>
      )}
    </div>
  );
}
