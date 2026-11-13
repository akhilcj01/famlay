import { CaretRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { StakeNumber } from "@/components/StakeNumber";
import { seasonLine } from "@/lib/home-ledgers";
import type { Record_ } from "@/lib/stats";

/**
 * My season (§3.2 item 2): one line, "You 7-3 · W-3 · +40 pts · +$25.68". Record and streak in mono,
 * nets roll once into place. Taps through to your profile. Before any result it says so plainly.
 */
export function SeasonStrip({ username, rec }: { username: string; rec: Record_ }) {
  const s = seasonLine(rec);
  const empty = rec.wins + rec.losses + rec.pushes === 0;
  return (
    <Link
      href={`/u/${encodeURIComponent(username)}`}
      className="group mt-3 flex min-h-11 items-center gap-3 border-b border-line py-2"
      aria-label={empty ? "Your season: no results yet" : `Your season: ${s.record}${s.streak ? `, streak ${s.streak}` : ""}${s.nets.length ? `, net ${s.nets.map((x) => x.text).join(", ")}` : ""}`}
    >
      <span className="text-label text-ink-2" aria-hidden>
        You
      </span>
      {empty ? (
        <span className="text-label text-ink-2" aria-hidden>
          No results yet. Your record starts with your first settled line.
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1" aria-hidden>
          <span className="num-sm text-ink">{s.record}</span>
          {s.streak && <span className={s.streakKind === "W" ? "num-sm text-gold" : "num-sm text-no"}>{s.streak}</span>}
          {s.nets.map((x) => (
            <StakeNumber key={x.stakeType} amount={x.amount} type={x.stakeType} duration={0.6} className="text-label font-semibold" />
          ))}
        </span>
      )}
      <CaretRightIcon size={16} className="ml-auto shrink-0 text-ink-3 transition-colors group-hover:text-ink" aria-hidden />
    </Link>
  );
}
