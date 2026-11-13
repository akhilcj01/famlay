import Link from "next/link";
import { activityText } from "@/lib/market-view";
import { timeAgo } from "@/lib/util";
import { Avatar, Empty } from "./ui";

export type ActivityItem = {
  id: string;
  type: string;
  text: string;
  createdAt: Date;
  user: { username: string; emoji: string };
  bet?: { slug: string } | null;
  group?: { id: string } | null;
};

const ICON: Record<string, string> = {
  PICK: "🔒",
  SETTLED: "⚖️",
  BET_CREATED: "📣",
  STAKE_SWITCHED: "⚡",
  JOINED: "👋",
  GROUP_JOINED: "🤝",
  GROUP_CREATED: "🏁",
  LINE_ADDED: "✍️",
  LINE_PROPOSED: "✍️",
  PROPOSAL: "🗳",
  VOTE: "✅",
  DISPUTE: "⚠️",
  PAID: "🤝",
  BADGE: "🏅",
};

export function ActivityList({ items }: { items: ActivityItem[] }) {
  if (!items.length) return <Empty>No action yet. Call something.</Empty>;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-panel">
      {items.map((a) => {
        const href = a.bet ? `/b/${a.bet.slug}` : a.group ? `/groups/${a.group.id}` : a.type === "BADGE" ? `/u/${encodeURIComponent(a.user.username)}#badges` : `/u/${encodeURIComponent(a.user.username)}`;
        return (
          <li key={a.id}>
            <Link href={href} className="flex items-start gap-3 px-3.5 py-3 hover:bg-white/[0.02]">
              <Avatar emoji={a.user.emoji} size="sm" />
              <p className="min-w-0 flex-1 text-[13px] leading-snug text-ink/90">
                <span className="font-semibold text-ink">{a.user.username}</span> {activityText(a.text)}
              </p>
              <span className="shrink-0 pt-0.5 text-[11px] text-mute">
                {ICON[a.type] ?? "•"} {timeAgo(a.createdAt)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export const activityInclude = {
  user: { select: { username: true, emoji: true } },
  bet: { select: { slug: true } },
  group: { select: { id: true } },
};
