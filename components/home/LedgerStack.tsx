import { ArrowClockwiseIcon, CaretRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { GroupMark } from "@/components/GroupMark";
import { Monogram } from "@/components/market/Monogram";
import { StakeNumber } from "@/components/StakeNumber";
import { templateHref } from "@/lib/catalog-bet";
import { coldStartIdeas } from "@/lib/cold-start";
import { ordinal, type LedgerRow, type NetLine } from "@/lib/home-ledgers";
import { cn } from "@/lib/util";
import { homeRows } from "./data";

function owedText(r: LedgerRow): string {
  if (!r.owed) return "";
  const join = (xs: NetLine[]) => xs.map((x) => x.text).join(", ");
  const parts = [r.owed.theyOwe.length ? `${r.name} owes you ${join(r.owed.theyOwe)}` : null, r.owed.youOwe.length ? `You owe ${r.name} ${join(r.owed.youOwe)}` : null];
  return parts.filter(Boolean).join(" · ");
}

/** The line: your share of decided games in ink, theirs in surface-3, a 3px gap between. */
function SplitBar({ share, delay = 0 }: { share: number | null; delay?: number }) {
  const pct = share == null ? null : Math.round(share * 100);
  return (
    <span className="mt-3 flex h-1.5 gap-[3px]">
      {pct != null && pct > 0 && <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${pct}%`, animationDelay: `${delay}ms` }} />}
      {(pct == null || pct < 100) && <span className="h-full flex-1 rounded-full bg-surface-3" />}
    </span>
  );
}

/**
 * One ledger row: circle mark, "vs TJ" or the group name, one number on the right (the lead net, or
 * the record when nothing numeric has moved), a quiet line of record, streak and standing, and the
 * split bar. Rows with open IOUs carry the IOU sentence and a text "Settle up" under them.
 * `flush` drops the side padding for lists that sit on the bare canvas (Home).
 */
export function LedgerRowView({ row: r, index = 0, flush = false }: { row: LedgerRow; index?: number; flush?: boolean }) {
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
  const streak = r.streak && r.streak.count >= 2 ? r.streak : null;
  return (
    <li data-ledger-row={r.kind}>
      <Link href={r.href} aria-label={label} className={cn("flex items-start gap-3 pt-4 transition-colors duration-[var(--dur-1)]", r.owed ? "pb-2" : "pb-4", !flush && "px-4 hover:bg-surface-2 focus-visible:bg-surface-2")}>
        {r.kind === "group" ? <GroupMark id={r.id} iconKey={r.iconKey} size={40} /> : <Monogram id={r.id} name={r.name} size={40} />}
        <span className="min-w-0 flex-1" aria-hidden>
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-[15px] leading-5 text-ink">{r.title}</span>
            {lead ? <StakeNumber amount={lead.amount} type={lead.stakeType} duration={0.6} className="num-md shrink-0" /> : <span className="num-md shrink-0 text-ink">{r.recordText}</span>}
          </span>
          <span className="mt-1 flex items-baseline justify-between gap-3 text-[13px] leading-[1.3] text-ink-3">
            <span className="num min-w-0 truncate">
              {lead && <span className="text-ink-2">{r.recordText}</span>}
              {streak && (
                <>
                  {lead && " · "}
                  <span className={streak.kind === "W" ? "text-gold" : undefined}>
                    {streak.kind}-{streak.count}
                  </span>
                </>
              )}
              {(lead || streak) && " · "}
              {r.standing}
              {r.open > 0 && <> · {r.open} open</>}
            </span>
            {rest.length > 0 && <span className="num shrink-0 whitespace-nowrap">{rest.map((x) => x.text).join("  ")}</span>}
          </span>
          <SplitBar share={r.share} delay={Math.min(index, 6) * 40} />
        </span>
      </Link>
      {r.owed && (
        <div className={cn("flex items-center justify-between gap-3 pb-1", flush ? "pl-[52px]" : "pl-[68px] pr-4")}>
          <p className="min-w-0 text-[13px] leading-[1.35] text-ink-3">{owedText(r)}</p>
          <Link href={`${r.href}#settle`} className="press -mr-2 flex h-11 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] text-ink hover:text-ink-2" aria-label={`Settle up with ${r.name}`}>
            Settle up
            <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
          </Link>
        </div>
      )}
    </li>
  );
}

/** The stack: every friend and group ledger as hairline rows on the canvas. */
export async function LedgerStack({ userId }: { userId: string }) {
  let rows: LedgerRow[];
  try {
    rows = await homeRows(userId);
  } catch {
    return (
      <div className="flex items-center justify-between gap-3 border-t border-line py-2" role="alert">
        <p className="text-[15px] text-ink-2">Couldn&apos;t load your ledgers.</p>
        <a href="/" className="press -mr-2 flex h-11 items-center gap-1.5 rounded-full px-2 text-[13px] text-ink hover:text-ink-2">
          <ArrowClockwiseIcon size={16} aria-hidden />
          Retry
        </a>
      </div>
    );
  }
  if (!rows.length) return <LedgerStackEmpty />;
  return (
    <ul className="divide-y divide-line border-t border-line" aria-label="Your ledgers">
      {rows.map((r, i) => (
        <LedgerRowView key={`${r.kind}-${r.id}`} row={r} index={i} flush />
      ))}
    </ul>
  );
}

/**
 * No ledgers yet, but not a cold start (there's a bet, nobody's taken the other side): one sentence,
 * the cold-start ideas (lib/cold-start.ts) as chips, and "Bet a friend by link".
 */
function LedgerStackEmpty() {
  const ideas = coldStartIdeas({ count: 3 });
  return (
    <div className="border-t border-line pt-4">
      <p className="text-[15px] text-ink">No ledgers yet</p>
      <p className="mt-1 max-w-[44ch] text-[13px] leading-[1.5] text-ink-3">A ledger starts when a friend takes the other side of your line. Post one and send it.</p>
      <ul className="mt-4 flex flex-wrap gap-2" aria-label="Ideas">
        {ideas.map((idea) => (
          <li key={idea.id}>
            <Link href={templateHref(idea.id)} className="chip" aria-label={`${idea.title}. ${idea.reason}`}>
              {idea.title}
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/new" className="press mt-2 inline-flex h-11 items-center gap-1 text-[13px] text-ink hover:text-ink-2">
        Bet a friend by link
        <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
      </Link>
    </div>
  );
}

/** Loading: skeleton rows in the exact row anatomy. */
export function LedgerStackSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="divide-y divide-line border-t border-line" aria-busy aria-label="Loading your ledgers">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex gap-3 py-4">
          <span className="skeleton h-10 w-10 shrink-0 !rounded-full" />
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-3">
              <span className="skeleton block h-4 w-24" />
              <span className="skeleton block h-4 w-16" />
            </span>
            <span className="mt-2 block">
              <span className="skeleton block h-3 w-36" />
            </span>
            <span className="skeleton mt-3 block h-1.5 w-full !rounded-full" />
          </span>
        </li>
      ))}
    </ul>
  );
}
