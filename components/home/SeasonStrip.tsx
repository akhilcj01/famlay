import Link from "next/link";
import { StakeNumber } from "@/components/StakeNumber";
import { seasonLine } from "@/lib/home-ledgers";
import type { Record_ } from "@/lib/stats";

/**
 * My season: the one hero on Home. The record in scoreboard numerals, then one quiet line of
 * context (streak as W-3, open bets) and the season nets in ink-2. Taps through to your profile.
 * Before any result it says so plainly. Archivo is subset to numerals, so the record's hyphen is
 * drawn as an en dash.
 */
export function SeasonStrip({ username, rec, open = 0 }: { username: string; rec: Record_; open?: number }) {
  const s = seasonLine(rec);
  const empty = rec.wins + rec.losses + rec.pushes === 0;
  const context = [open > 0 ? `${open} open ${open === 1 ? "bet" : "bets"}` : null].filter(Boolean);
  return (
    <Link
      href={`/u/${encodeURIComponent(username)}`}
      className="block rounded-[10px] pt-2 lg:pt-0"
      aria-label={empty ? "Your season: no results yet" : `Your season: ${s.record}${s.streak ? `, streak ${s.streak}` : ""}${s.nets.length ? `, net ${s.nets.map((x) => x.text).join(", ")}` : ""}`}
    >
      <span className="block text-[13px] text-ink-3" aria-hidden>
        Your season
      </span>
      <span className={empty ? "num-hero mt-3 block text-ink-3" : "num-hero mt-3 block text-ink"} aria-hidden>
        {s.record.replace(/-/g, "–")}
      </span>
      {empty ? (
        <span className="mt-3 block max-w-[36ch] text-[13px] leading-[1.5] text-ink-3" aria-hidden>
          No results yet. Your record starts with your first settled line.
        </span>
      ) : (
        <>
          <span className="num mt-3 flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink-2" aria-hidden>
            {s.streak && <span className={s.streakKind === "W" ? "text-gold" : "text-ink-2"}>{s.streak}</span>}
            {s.streak && context.length > 0 && <span className="text-ink-3">·</span>}
            {context.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </span>
          {s.nets.length > 0 && (
            <span className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[13px] text-ink-3" aria-hidden>
              {s.nets.map((x) => (
                <StakeNumber key={x.stakeType} amount={x.amount} type={x.stakeType} duration={0.6} colored={false} />
              ))}
            </span>
          )}
        </>
      )}
    </Link>
  );
}
