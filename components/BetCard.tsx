import Link from "next/link";
import { formatAmerican } from "@/lib/odds/american";
import { STAKES, formatStake, type StakeType } from "@/lib/stakes";
import { cn, timeAgo } from "@/lib/util";
import { Avatar, Pill } from "./ui";

export type BetCardData = {
  slug: string;
  title: string;
  status: string;
  stakeType: string;
  stakeAmount: number;
  createdAt: Date;
  creator: { username: string; emoji: string };
  group?: { name: string; emoji: string } | null;
  markets: { label: string; result: string | null; outcomes: { key: string; label: string; odds: number; prob: number }[] }[];
  _count: { picks: number };
};

const TEMPLATE_ICON: Record<string, string> = { VIDEO_GAME: "🎮", SHOOTING: "🏀", H2H: "🥊", CUSTOM: "✨" };

export function BetCard({ bet, template, myNet }: { bet: BetCardData; template?: string; myNet?: number | null }) {
  const m = bet.markets[0];
  const stake = STAKES[bet.stakeType as StakeType];
  return (
    <Link href={`/b/${bet.slug}`} className="block rounded-2xl border border-line bg-panel p-3.5 transition hover:border-mute/40 active:scale-[0.99]">
      <div className="flex items-start gap-3">
        <Avatar emoji={bet.creator.emoji} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">
            {template && <span className="mr-1">{TEMPLATE_ICON[template]}</span>}
            {bet.title}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-mute">
            {bet.creator.username} · {timeAgo(bet.createdAt)}
            {bet.group ? ` · ${bet.group.emoji} ${bet.group.name}` : ""} · {bet._count.picks} picks
          </p>
        </div>
        {bet.status === "OPEN" ? (
          <Pill tone="yes">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yes" /> Open
          </Pill>
        ) : bet.status === "VOID" ? (
          <Pill>Void</Pill>
        ) : myNet != null && myNet !== 0 ? (
          <Pill tone={myNet > 0 ? "yes" : "no"}>{formatStake(myNet, bet.stakeType, true)}</Pill>
        ) : (
          <Pill>Final</Pill>
        )}
      </div>
      {m && (
        <div className="mt-3 flex gap-1.5">
          {m.outcomes.map((o, i) => {
            const tone = o.key === "draw" ? "draw" : i === 0 ? "yes" : i === m.outcomes.length - 1 ? "no" : "draw";
            const won = m.result === o.key;
            const lost = m.result && m.result !== "PUSH" && !won;
            return (
              <div key={o.key} className={cn("min-w-0 flex-1 rounded-lg bg-panel-2 px-2.5 py-2", lost && "opacity-40", won && "ring-1 ring-yes")}>
                <p className="truncate text-[11px] text-mute">{o.label}</p>
                <p className={cn("num text-[15px] font-bold", tone === "yes" ? "text-yes" : tone === "no" ? "text-no" : "text-draw")}>
                  {formatAmerican(o.odds)} <span className="text-[10px] font-normal text-mute">{Math.round(o.prob * 100)}%</span>
                </p>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-2 text-[11px] text-mute">
        {stake?.emoji} {formatStake(bet.stakeAmount, bet.stakeType)} a pick
        {bet.markets.length > 1 ? ` · +${bet.markets.length - 1} more market${bet.markets.length > 2 ? "s" : ""}` : ""}
      </p>
    </Link>
  );
}

export const betCardInclude = {
  creator: { select: { username: true, emoji: true } },
  group: { select: { name: true, emoji: true } },
  markets: { orderBy: { sort: "asc" as const }, include: { outcomes: { orderBy: { sort: "asc" as const } } } },
  _count: { select: { picks: true } },
};
