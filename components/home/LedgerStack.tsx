import { ArrowClockwiseIcon, CaretRightIcon, CheckCircleIcon, LinkIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { GroupMark } from "@/components/GroupMark";
import { Monogram } from "@/components/market/Monogram";
import { StakeNumber } from "@/components/StakeNumber";
import { templateHref } from "@/lib/catalog-bet";
import { coldStartIdeas } from "@/lib/cold-start";
import { ordinal, type LedgerRow, type NetLine } from "@/lib/home-ledgers";
import { cn } from "@/lib/util";
import { homeRows } from "./data";

const toneText = { up: "text-yes", down: "text-no", even: "text-ink-2" } as const;

/** "+40 pts · −1 meal" with each number in its own meaning color (sign is in the text too). */
function NetList({ nets, className }: { nets: NetLine[]; className?: string }) {
  if (!nets.length) return null;
  return (
    <span className={cn("num-sm whitespace-nowrap", className)}>
      {nets.map((x, i) => (
        <span key={x.stakeType}>
          {i > 0 && <span className="text-ink-3"> · </span>}
          <span className={toneText[x.tone]}>{x.text}</span>
        </span>
      ))}
    </span>
  );
}

function owedText(r: LedgerRow): string {
  if (!r.owed) return "";
  const join = (xs: NetLine[]) => xs.map((x) => x.text).join(", ");
  const parts = [r.owed.theyOwe.length ? `${r.name} owes you ${join(r.owed.theyOwe)}` : null, r.owed.youOwe.length ? `You owe ${r.name} ${join(r.owed.youOwe)}` : null];
  return parts.filter(Boolean).join(" · ");
}

/**
 * One ledger row (§3.2 anatomy): monogram, "vs TJ" or the group name, the record line in mono, the
 * net per stake on the right (the first one large and rolling), and a 3px ahead/behind bar with
 * who's up in words. Rows with open IOUs carry a quiet "Settle up" under them.
 */
export function LedgerRowView({ row: r, index = 0 }: { row: LedgerRow; index?: number }) {
  const [lead, ...rest] = r.nets;
  const label = [
    r.title,
    `record ${r.recordText}`,
    r.place ? `${ordinal(r.place)} of ${r.of}` : null,
    r.streak && r.streak.count >= 2 ? `${r.streak.kind === "W" ? "won" : "lost"} last ${r.streak.count}` : null,
    r.open ? `${r.open} open` : null,
    r.nets.length ? `net ${r.nets.map((x) => x.text).join(", ")}` : null,
    r.standing,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li data-ledger-row={r.kind}>
      <Link href={r.href} aria-label={label} className="flex gap-3 px-4 py-3.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-2 focus-visible:bg-surface-2">
        {r.kind === "group" ? <GroupMark id={r.id} iconKey={r.iconKey} size={40} /> : <Monogram id={r.id} name={r.name} size={40} />}
        <span className="min-w-0 flex-1" aria-hidden>
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-body font-semibold">{r.title}</span>
            {lead ? (
              <StakeNumber amount={lead.amount} type={lead.stakeType} duration={0.6} className="num-md shrink-0" />
            ) : (
              // Bragging only, nothing numeric moved: the record is the score.
              <span className="num-md shrink-0 text-ink">{r.recordText}</span>
            )}
          </span>
          {/* Secondary nets drop under the record line rather than squeezing it. */}
          <span className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="num-sm whitespace-nowrap text-ink-2">
              {r.recordText}
              {r.place != null && <> · {ordinal(r.place)}</>}
              {r.streak && r.streak.count >= 2 && (
                <>
                  {" · "}
                  <span className={r.streak.kind === "W" ? "text-gold" : "text-no"}>
                    {r.streak.kind}-{r.streak.count}
                  </span>
                </>
              )}
              {r.open > 0 && <> · {r.open} open</>}
            </span>
            <NetList nets={rest} className="ml-auto" />
          </span>
          <span className="mt-2.5 flex items-center gap-3">
            <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-surface-3">
              {r.share != null && <span className="bar-in block h-full rounded-full bg-ink" style={{ width: `${Math.round(r.share * 100)}%`, animationDelay: `${Math.min(index, 6) * 40}ms` }} />}
            </span>
            <span className={cn("shrink-0 text-micro", toneText[r.tone])}>{r.standing}</span>
          </span>
        </span>
      </Link>
      {r.owed && (
        <div className="-mt-1 flex items-center justify-between gap-3 pb-3 pl-[68px] pr-4">
          <p className="min-w-0 text-label text-ink-2">{owedText(r)}</p>
          <Link
            href={`${r.href}#settle`}
            className="press flex h-11 shrink-0 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-label font-semibold text-ink hover:bg-surface-3"
            aria-label={`Settle up with ${r.name}`}
          >
            <CheckCircleIcon size={16} aria-hidden />
            Settle up
          </Link>
        </div>
      )}
    </li>
  );
}

/** The stack (§3.2): every friend and group ledger in one surface with hairlines. */
export async function LedgerStack({ userId }: { userId: string }) {
  let rows: LedgerRow[];
  try {
    rows = await homeRows(userId);
  } catch {
    return (
      <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-surface-1 px-4 py-3" role="alert">
        <p className="text-body text-ink-2">Couldn&apos;t load your ledgers.</p>
        <a href="/" className="press flex h-11 items-center gap-1.5 rounded-[10px] border border-line-strong px-3 text-label font-semibold hover:bg-surface-3">
          <ArrowClockwiseIcon size={16} aria-hidden />
          Retry
        </a>
      </div>
    );
  }
  if (!rows.length) return <LedgerStackEmpty />;
  return (
    <ul className="raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-label="Your ledgers">
      {rows.map((r, i) => (
        <LedgerRowView key={`${r.kind}-${r.id}`} row={r} index={i} />
      ))}
    </ul>
  );
}

/**
 * No ledgers yet, but not a cold start (there's a bet, nobody's taken the other side): the cold-start
 * ideas (lib/cold-start.ts, same tiles and tap budget) plus "Bet a friend by link".
 */
function LedgerStackEmpty() {
  const ideas = coldStartIdeas({ count: 3 });
  return (
    <div className="raised overflow-hidden rounded-[14px] border border-line bg-surface-1">
      <div className="px-4 py-3.5">
        <p className="text-body font-semibold">No ledgers yet</p>
        <p className="mt-0.5 text-label text-ink-2">A ledger starts when a friend takes the other side of your line. Post one and send it.</p>
      </div>
      <ul className="divide-y divide-line border-t border-line" aria-label="Ideas">
        {ideas.map((idea) => (
          <li key={idea.id}>
            <Link href={templateHref(idea.id)} className="press flex min-h-11 items-center gap-3 px-4 py-3 hover:bg-surface-2" aria-label={`${idea.title}. ${idea.reason}`}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-semibold">{idea.title}</span>
                <span className="block text-label text-ink-2">{idea.reason}</span>
              </span>
              <CaretRightIcon size={16} className="shrink-0 text-ink-3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/new" className="press flex h-12 items-center justify-center gap-2 border-t border-line text-label font-semibold hover:bg-surface-2">
        <LinkIcon size={16} aria-hidden />
        Bet a friend by link
      </Link>
    </div>
  );
}

/** Loading (§3.2): skeleton rows in the exact row anatomy. */
export function LedgerStackSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-busy aria-label="Loading your ledgers">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex gap-3 px-4 py-3.5">
          <span className="skeleton h-10 w-10 shrink-0 !rounded-[10px]" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-3">
              <span className="skeleton block h-4 w-24" />
              <span className="skeleton block h-4 w-16" />
            </span>
            <span className="mt-2 flex items-center justify-between gap-3">
              <span className="skeleton block h-3 w-28" />
              <span className="skeleton block h-3 w-12" />
            </span>
            <span className="mt-3 flex items-center gap-3">
              <span className="skeleton block h-[3px] flex-1" />
              <span className="skeleton block h-3 w-14" />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
