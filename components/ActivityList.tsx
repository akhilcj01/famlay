import { CaretRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Fragment } from "react";
import { Monogram } from "@/components/market/Monogram";
import { prisma } from "@/lib/db";
import { collapseJoins, stripEmoji, joinedCount, joinedNames, ledgerText, ODDS_TOKEN, type LedgerRow } from "@/lib/ledger-view";
import { amountBetSlugs } from "@/lib/feed";
import { timeAgo } from "@/lib/util";

export type ActivityItem = {
  id: string;
  type: string;
  text: string;
  createdAt: Date;
  user: { id: string; username: string };
  bet?: { slug: string; title: string; creatorId: string; groupId: string | null } | null;
  group?: { id: string } | null;
};

/** Odds inside a sentence set in ink tabular figures, the rest as text. */
function Verb({ text }: { text: string }) {
  const parts = text.split(ODDS_TOKEN);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="num text-ink">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function hrefFor(a: ActivityItem): string {
  if (a.bet) return `/b/${a.bet.slug}`;
  if (a.group) return `/groups/${a.group.id}`;
  const u = `/u/${encodeURIComponent(a.user.username)}`;
  return a.type === "BADGE" ? `${u}#badges` : u;
}

/** Relative time, ink-3, at the end of the sentence it belongs to. */
function Time({ at }: { at: Date }) {
  return (
    <time dateTime={at.toISOString()} className="num ml-1.5 whitespace-nowrap text-[13px] text-ink-3">
      {timeAgo(at)}
    </time>
  );
}

type Row = LedgerRow<ActivityItem>;
const at = (r: Row) => (r.kind === "one" ? r.item.createdAt : r.createdAt);

/** Feed sections by age, so a long list is not one undifferentiated run. Elapsed time only: no time zone involved. */
function byAge(rows: Row[]): { label: string; rows: Row[] }[] {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;
  const out = [
    { label: "Last 24 hours", rows: [] as Row[] },
    { label: "This week", rows: [] as Row[] },
    { label: "Earlier", rows: [] as Row[] },
  ];
  for (const r of rows) {
    const age = now - at(r).getTime();
    out[age < DAY ? 0 : age < 7 * DAY ? 1 : 2].rows.push(r);
  }
  return out.filter((g) => g.rows.length);
}

/**
 * The Venmo-style ledger. Typographic rows on the canvas: a monogram, one sentence with the actor in
 * ink and the rest in ink-2 (odds in ink), the relative time in ink-3 at the end of the line, and
 * the bet title under it. Runs of consecutive joins collapse into one row. `grouped` splits the
 * list into age sections (the feed page). Amounts only where the viewer is in the bet.
 */
export async function ActivityList({ items, viewerId, empty = "Nothing on the ledger yet.", grouped = false }: { items: ActivityItem[]; viewerId?: string | null; empty?: string; grouped?: boolean }) {
  if (!items.length)
    return (
      <div>
        <p className="text-[15px] text-ink-2">{empty}</p>
        <Link href="/new" className="press mt-1 inline-flex min-h-11 items-center gap-1 text-[13px] text-ink hover:text-ink-2">
          Call a bet
          <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
        </Link>
      </div>
    );
  // Callers pass rows already redacted (getFeedForViewer, redactActivity); this is the second lock.
  const insiders = await amountBetSlugs(prisma, viewerId, items);
  const rows = collapseJoins(items);
  const list = (rs: Row[]) => (
    <ul className="space-y-5">
      {rs.map((r) => (
        <li key={r.kind === "one" ? r.item.id : r.id}>{r.kind === "one" ? <OneRow a={r.item} amounts={!r.item.bet || insiders.has(r.item.bet.slug)} /> : <JoinedRow run={r} />}</li>
      ))}
    </ul>
  );
  if (!grouped) return list(rows);
  return (
    <div className="space-y-10">
      {byAge(rows).map((g) => (
        <section key={g.label}>
          <h2 className="mb-4 border-b border-line pb-2 text-[13px] text-ink-3">{g.label}</h2>
          {list(g.rows)}
        </section>
      ))}
    </div>
  );
}

function OneRow({ a, amounts }: { a: ActivityItem; amounts: boolean }) {
  const verb = ledgerText(a.text, { betTitle: a.bet?.title, amounts, type: a.type });
  const href = hrefFor(a);
  return (
    <div className="group relative flex items-start gap-3">
      <Monogram id={a.user.id} name={a.user.username} size={32} />
      <div className="min-w-0 flex-1 pt-px">
        <p className="text-[15px] leading-[1.4] text-ink-2">
          {/* The whole row is one link (stretched); the bet title below is the visible link text. */}
          <Link href={href} className="text-ink after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']">
            {a.user.username}
          </Link>{" "}
          <Verb text={verb} />
          <Time at={a.createdAt} />
        </p>
        {a.bet && <p className="mt-0.5 truncate text-[13px] text-ink-3 underline decoration-transparent underline-offset-2 group-hover:decoration-line-strong">{stripEmoji(a.bet.title)}</p>}
      </div>
    </div>
  );
}

function JoinedRow({ run }: { run: Extract<Row, { kind: "joined" }> }) {
  const people = [...new Map(run.items.map((i) => [i.user.id, i.user])).values()];
  const n = joinedCount(run.items);
  const first = run.items[0];
  return (
    <div className="relative flex items-start gap-3">
      <span className="flex w-8 shrink-0 -space-x-4" aria-hidden>
        {people.slice(0, 2).map((p) => (
          <Monogram key={p.id} id={p.id} name={p.username} size={people.length > 1 ? 24 : 32} className={people.length > 1 ? "ring-2 ring-bg" : undefined} />
        ))}
      </span>
      <p className="min-w-0 flex-1 pt-px text-[15px] leading-[1.4] text-ink-2">
        <Link href={hrefFor(first)} className="text-ink after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']">
          {n} {n === 1 ? "person" : "people"}
        </Link>{" "}
        {run.verb} <span className="text-ink-3">·</span> {joinedNames(people.map((p) => p.username))}
        <Time at={run.createdAt} />
      </p>
    </div>
  );
}

// Lives in lib/feed.ts (shared with getFeedForViewer); re-exported for existing page imports.
export { activityInclude } from "@/lib/feed";
