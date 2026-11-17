"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createPriceAlertAction, createSlipAction } from "@/app/actions";
import { american, parlayOf, type BoardEvent, type BoardPick } from "@/lib/books/odds";
import { buildParlays, legName, type Style } from "@/lib/books/parlay-builder";
import { cn } from "@/lib/util";

/**
 * One sport's games with the best price on every side, and a slip. Tapping a price adds it to the
 * slip; the slip shows what the parlay pays at each book that has every leg, best first, and how
 * that compares with the books' own fair chance. Prices only: the bet itself is placed at the book.
 */
const when = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(t)) : "";
};
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const GROUPS: BoardPick["group"][] = ["Winner", "Total", "Spread"];

export function LinesBoard({ sport, sportKey, events, asOf }: { sport: string; /** The odds provider's key for this sport, for alerts. */ sportKey: string; events: BoardEvent[]; asOf: string | null }) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  // On a phone the slip is a one-line bar until it is opened, so it never hides the board.
  const [open, setOpen] = useState(false);
  const [want, setWant] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [stake, setStake] = useState("");
  const [slipNote, setSlipNote] = useState<string | null>(null);
  const [logging, setLogging] = useState(false);
  const logSlip = (book: string, title: string) => {
    const amount = Number(stake.trim().replace(/^\$/, ""));
    if (!(amount >= 1)) return setSlipNote("Type what you staked, like 20.");
    // A plain flag, not a transition: the button must come back even if the page refresh is slow.
    setLogging(true);
    void createSlipAction({ sport: sportKey, pickIds: legs.map((l) => l.pick.id), book, stake: amount })
      .then((r) => {
        const ok = Boolean(r && r.ok);
        setSlipNote(ok ? "Tracking it. You will get a note if it gets well ahead, wins or loses." : ((r && !r.ok && r.error) || `Could not save that. Is every leg posted at ${title}?`));
        if (ok) {
          setStake("");
          router.refresh();
        }
      })
      .catch(() => setSlipNote("Could not save that. Try again."))
      .finally(() => setLogging(false));
  };
  const setAlert = () => {
    const leg = legs[0];
    const target = Number(want.trim().replace("\u2212", "-").replace(/^\+/, ""));
    if (!leg || !Number.isInteger(target) || Math.abs(target) < 100) return setNote("Type a price like +150 or -110.");
    startSave(async () => {
      const name = leg.pick.group === "Winner" && leg.pick.label !== "Draw" ? `${leg.pick.label} to win` : leg.pick.label;
      const r = await createPriceAlertAction({ sport: sportKey, pickId: leg.pick.id, point: leg.pick.point, label: `${name} \u00b7 ${leg.event.away} at ${leg.event.home}`, target });
      const ok = Boolean(r && r.ok);
      setNote(ok ? `You will get a note when it reaches ${american(target)} or better.` : ((r && !r.ok && r.error) || "Could not save that alert."));
      if (ok) setWant("");
    });
  };
  const byId = useMemo(() => new Map(events.flatMap((e) => e.picks.map((p) => [p.id, { pick: p, event: e }] as const))), [events]);
  const legs = picked.flatMap((id) => byId.get(id) ?? []);
  const parlay = useMemo(() => parlayOf(legs.map((l) => l.pick)), [legs]);

  const toggle = (p: BoardPick) =>
    setPicked((cur) => {
      if (cur.includes(p.id)) return cur.filter((x) => x !== p.id);
      // One side of a line at a time: picking the other side replaces it.
      const [ev, market] = p.id.split(":");
      return [...cur.filter((x) => !x.startsWith(`${ev}:${market}:`)), p.id].slice(-8);
    });

  // Parlays worth a look, built from this board.
  const [wantLegs, setWantLegs] = useState(3);
  const [style, setStyle] = useState<Style>("balanced");
  const built = useMemo(() => buildParlays(events, { legs: wantLegs, style, take: 3 }), [events, wantLegs, style]);
  const best = parlay.books[0];
  const friendText = legs.length === 1 ? `${legs[0].pick.label}${legs[0].pick.group === "Winner" && legs[0].pick.label !== "Draw" ? ` beat ${legs[0].pick.label === legs[0].event.home ? legs[0].event.away : legs[0].event.home}` : ` in ${legs[0].event.away} at ${legs[0].event.home}`}` : "";

  return (
    <div className="pb-40 lg:pb-0">
      <p className="mt-4 text-[13px] text-ink-3">
        {sport}
        {asOf ? ` · prices as of ${asOf}` : ""}
      </p>
      <section className="mt-2 border-y border-line py-4" aria-label="Build a parlay">
        <h2 className="text-[15px] font-medium text-ink">Build me a parlay</h2>
        <p className="mt-1 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">Legs from different games, each at a fair price or close to it, with the real chance the whole thing hits.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[2, 3, 4].map((k) => (
            <button key={k} type="button" aria-pressed={wantLegs === k} onClick={() => setWantLegs(k)} className={cn("chip", wantLegs === k ? "bg-ink text-bg" : "text-ink-2")}>
              {k} legs
            </button>
          ))}
          {(["safer", "balanced", "longshot"] as Style[]).map((x) => (
            <button key={x} type="button" aria-pressed={style === x} onClick={() => setStyle(x)} className={cn("chip", style === x ? "bg-ink text-bg" : "text-ink-2")}>
              {x === "safer" ? "Safer" : x === "balanced" ? "Balanced" : "Longshot"}
            </button>
          ))}
        </div>
        {built.length === 0 ? (
          <p className="mt-3 text-[13px] text-ink-2">Nothing fits right now: no book is paying a fair price on {wantLegs} such legs. Try fewer legs or another style.</p>
        ) : (
          <ul className="mt-1 divide-y divide-line">
            {built.map((p) => (
              <li key={`${p.book}:${p.legs.map((l) => l.pick.id).join("|")}`} className="py-3">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="font-score text-[28px] leading-none text-ink">{pct(p.chance)}</p>
                    <p className="mt-1 text-[13px] text-ink-3">chance to hit</p>
                  </div>
                  <div className="text-right">
                    <p className="font-score text-[22px] leading-none text-ink">{american(p.price)}</p>
                    <p className={cn("mt-1 text-[13px]", p.edge >= 0.02 ? "text-yes" : "text-ink-3")}>
                      {p.title} · {Math.abs(p.edge) < 0.005 ? "fair" : `${Math.round(Math.abs(p.edge) * 100)}% ${p.edge > 0 ? "over" : "under"} fair`}
                    </p>
                  </div>
                </div>
                <ul className="mt-2 space-y-1 text-[13px] text-ink-2">
                  {p.legs.map((l) => (
                    <li key={l.pick.id} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">
                        {legName(l.pick)} <span className="text-ink-3">· {l.event.away} at {l.event.home}</span>
                      </span>
                      <span className="shrink-0">
                        {american(l.price)} · {pct(l.pick.fair ?? 0)}
                      </span>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={() => { setPicked(p.legs.map((l) => l.pick.id)); setOpen(true); }} className="press mt-2 flex h-11 items-center rounded-full border border-line px-4 text-[13px] text-ink">
                  Put it on the slip
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">The chance comes from the middle of all the books with their margin taken out. It is a fair estimate, not a prediction, and most parlays lose.</p>
      </section>
      <ul className="mt-4 divide-y divide-line border-b border-line" aria-label={`${sport} games`}>
        {events.map((e) => (
          <li key={e.id} className="py-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 truncate text-[15px] text-ink">
                {e.away} <span className="text-ink-3">at</span> {e.home}
              </p>
              <p className="shrink-0 text-[13px] text-ink-3">{e.live ? "Live" : when(e.start)}</p>
            </div>
            {GROUPS.map((g) => {
              const picks = e.picks.filter((p) => p.group === g);
              if (!picks.length) return null;
              return (
                <div key={g} className="mt-3">
                  <p className="text-[13px] text-ink-3">{g}</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {picks.map((p) => {
                      const on = picked.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(p)}
                          className={cn("press flex min-h-11 items-center gap-2 rounded-full border px-3.5 text-left text-[13px]", on ? "border-ink bg-ink text-bg" : "border-line text-ink")}
                        >
                          <span className="max-w-[22ch] truncate">{p.label}</span>
                          <span className={cn("font-score text-[15px]", on ? "text-bg" : "text-ink")}>{american(p.prices[0].price)}</span>
                          <span className={on ? "text-bg/70" : "text-ink-3"}>{p.prices[0].title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </li>
        ))}
      </ul>
      <p className="mt-3 max-w-[60ch] text-[13px] leading-[1.45] text-ink-3">Each price is the best one posted and the book posting it. Bets are placed by you, with the sportsbook.</p>

      {legs.length > 0 && (
        <section aria-label="Slip" className="fixed inset-x-0 bottom-[calc(80px+env(safe-area-inset-bottom))] z-30 max-h-[70dvh] overflow-y-auto border-t border-line-strong bg-surface-1 px-4 py-2 lg:static lg:mt-6 lg:max-h-none lg:rounded-[14px] lg:border lg:border-line lg:py-4">
          <div className="flex items-center justify-between gap-3">
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-left lg:pointer-events-none">
              <h2 className="shrink-0 text-[15px] font-medium">{legs.length === 1 ? "1 pick" : `${legs.length}-leg parlay`}</h2>
              <span className={cn("min-w-0 truncate text-[13px] text-ink-2 lg:hidden", open && "hidden")}>{best ? `${best.title} ${american(best.price)} · Details` : "Details"}</span>
            </button>
            <button type="button" onClick={() => { setPicked([]); setOpen(false); }} className="flex h-11 shrink-0 items-center text-[13px] text-ink-3">
              Clear
            </button>
          </div>
          <div className={cn(open ? "block" : "hidden", "pb-2 lg:block lg:pb-0")}>
          <ul className="text-[13px] text-ink-2">
            {legs.map((l) => (
              <li key={l.pick.id} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0 truncate">
                  {l.pick.label} <span className="text-ink-3">· {l.event.away} at {l.event.home}</span>
                </span>
                <button type="button" aria-label={`Remove ${l.pick.label}`} onClick={() => toggle(l.pick)} className="flex h-9 shrink-0 items-center text-ink-3">
                  Remove
                </button>
              </li>
            ))}
          </ul>
          {best ? (
            <>
              <div className="mt-3 flex items-end justify-between gap-3 border-t border-line pt-3">
                <div>
                  <p className="text-[13px] text-ink-3">Best at</p>
                  <p className="text-[15px] text-ink">{best.title}</p>
                </div>
                <p className="font-score text-[28px] leading-none text-ink">{american(best.price)}</p>
              </div>
              {parlay.books.length > 1 && (
                <ul className="mt-2 text-[13px] text-ink-2">
                  {parlay.books.slice(1, 6).map((b) => (
                    <li key={b.book} className="flex justify-between py-0.5">
                      <span>{b.title}</span>
                      <span>{american(b.price)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {parlay.fair != null && (
                <p className="mt-3 text-[13px] leading-[1.45] text-ink-2">
                  The books put this at about {pct(parlay.fair)} to hit. The best price needs {pct(1 / best.decimal)} to break even
                  {parlay.edge != null ? (parlay.edge > 0.005 ? `, so it pays about ${Math.round(parlay.edge * 100)}% more than fair.` : parlay.edge < -0.005 ? `, so it pays about ${Math.round(-parlay.edge * 100)}% less than fair.` : ", which is about fair.") : "."}
                </p>
              )}
              {parlay.sameGame && <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">Two of these are from the same game. Books price those together, so treat this number as an estimate.</p>}
              {best.link && (
                <a href={best.link} target="_blank" rel="noopener noreferrer nofollow" className="press mt-3 flex h-11 items-center justify-center rounded-full bg-ink px-4 text-[15px] font-medium text-bg">
                  Open {best.title}
                </a>
              )}
            </>
          ) : (
            <p className="mt-3 border-t border-line pt-3 text-[13px] text-ink-2">No single book posts every one of these at these numbers.</p>
          )}
          {best && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-[13px] text-ink-3">Placed this at {best.title}? Log it and the app tracks what it is worth as the games play.</p>
              <div className="mt-2 flex items-center gap-2">
                <input value={stake} onChange={(e) => { setStake(e.target.value); setSlipNote(null); }} inputMode="decimal" maxLength={8} aria-label="What you staked, in dollars" placeholder="$20" className="h-11 w-24 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none" />
                <button type="button" onClick={() => logSlip(best.book, best.title)} disabled={logging || !stake.trim()} className="press h-11 rounded-full border border-line px-4 text-[15px] text-ink disabled:opacity-40">
                  {logging ? "Saving" : "Track it"}
                </button>
              </div>
              {slipNote && <p className="mt-2 text-[13px] text-ink-2" aria-live="polite">{slipNote}</p>}
            </div>
          )}
          {legs.length === 1 && (
            <div className="mt-3 border-t border-line pt-3">
              <p className="text-[13px] text-ink-3">Want a better price? Get a note when any book reaches it.</p>
              <div className="mt-2 flex items-center gap-2">
                <input value={want} onChange={(e) => { setWant(e.target.value); setNote(null); }} inputMode="text" maxLength={6} aria-label="Price to alert at" placeholder={best ? american(best.price + (best.price > 0 ? 20 : 15)) : "+150"} className="h-11 w-24 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none" />
                <button type="button" onClick={setAlert} disabled={saving || !want.trim()} className="press h-11 rounded-full border border-line px-4 text-[15px] text-ink disabled:opacity-40">
                  {saving ? "Saving" : "Alert me"}
                </button>
              </div>
              {note && <p className="mt-2 text-[13px] text-ink-2" aria-live="polite">{note}</p>}
            </div>
          )}
          {friendText && (
            <Link href={`/new?q=${encodeURIComponent(friendText)}&go=1`} className="mt-2 flex h-11 items-center justify-center text-[13px] text-ink-2 underline underline-offset-2">
              Bet a friend on this instead
            </Link>
          )}
          </div>
        </section>
      )}
    </div>
  );
}
