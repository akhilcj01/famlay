"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { placeFamPicksAction } from "@/app/actions";
import type { ReasonedLeg } from "@/lib/advisor/build-parlay";
import { famKey, readPrice } from "@/lib/advisor/fam-bet";
import { american } from "@/lib/books/odds";
import { cn } from "@/lib/util";

/**
 * "I placed this": under Fam's picks, the user says which legs they actually bet, where, for how much
 * and at what price. It is logged as a slip (followed like any other) and those legs go on their own
 * record with Fam, against the ones they passed on.
 */
const field = "h-11 rounded-[10px] border border-line bg-transparent px-3 text-[15px] text-ink placeholder:text-ink-3 focus:border-line-strong focus:outline-none";

export function PlacedIt({ legs }: { legs: ReasonedLeg[] }) {
  const placeable = useMemo(() => legs.flatMap((l) => (l.bet ? [{ leg: l, key: famKey(l.bet) }] : [])), [legs]);
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<string[]>(() => placeable.map((p) => p.key));
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(placeable.map((p) => [p.key, p.leg.price != null ? american(p.leg.price) : ""])));
  const [book, setBook] = useState(() => placeable.map((p) => p.leg.book).find((b) => b && b !== "Kalshi") ?? "");
  const [stake, setStake] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  if (!placeable.length) return null;

  const save = () => {
    const chosen = placeable.filter((p) => on.includes(p.key));
    if (!chosen.length) return setNote({ ok: false, text: "Tick the legs you placed." });
    const priced = chosen.map((p) => ({ key: p.key, price: readPrice(prices[p.key] ?? "") }));
    const bad = priced.findIndex((p) => p.price == null);
    if (bad >= 0) return setNote({ ok: false, text: `Type the price you got for ${chosen[bad].leg.title}, like -110 or +150.` });
    const amount = Number(stake.trim().replace(/^\$/, ""));
    if (!(amount >= 1)) return setNote({ ok: false, text: "Type what you staked, like 20." });
    if (!book.trim()) return setNote({ ok: false, text: "Type the book you placed it at." });
    setSaving(true);
    setNote(null);
    void placeFamPicksAction({ book: book.trim(), stake: amount, legs: priced.map((p) => ({ key: p.key, price: p.price as number })) })
      .then((r) => {
        if (r && r.ok) {
          setDone(true);
          setNote({ ok: true, text: `Logged ${chosen.length === 1 ? "it" : `all ${chosen.length}`}. It is followed on Lines and counts on your record with Fam.` });
        } else setNote({ ok: false, text: (r && !r.ok && r.error) || "Could not save that. Try again." });
      })
      .catch(() => setNote({ ok: false, text: "Could not save that. Try again." }))
      .finally(() => setSaving(false));
  };

  if (done)
    return (
      <p role="status" className="mt-3 text-[13px] leading-[1.45] text-ink-2">
        {note?.text}{" "}
        <Link href="/props/record#yours" className="text-ink underline underline-offset-2">
          Your record
        </Link>
      </p>
    );

  return (
    <div className="mt-3">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="press flex h-11 items-center rounded-full border border-line px-4 text-[15px] text-ink">
          I placed {placeable.length === 1 ? "this" : "some of these"}
        </button>
      ) : (
        <fieldset className="rounded-[14px] border border-line p-3">
          <legend className="px-1 text-[13px] text-ink-3">What you placed, and the price you got</legend>
          <ul className="divide-y divide-line">
            {placeable.map(({ leg, key }) => {
              const ticked = on.includes(key);
              return (
                <li key={key} className="flex items-center gap-3 py-1.5">
                  <label className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={ticked} onChange={() => setOn((cur) => (cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]))} className="size-5 shrink-0 accent-[var(--color-ink)]" />
                    <span className={cn("truncate text-[15px]", ticked ? "text-ink" : "text-ink-3")}>{leg.title}</span>
                  </label>
                  <input
                    inputMode="text"
                    autoComplete="off"
                    aria-label={`Price you got for ${leg.title}`}
                    placeholder="-110"
                    disabled={!ticked}
                    value={prices[key] ?? ""}
                    onChange={(e) => setPrices((cur) => ({ ...cur, [key]: e.target.value }))}
                    className={cn(field, "w-24 shrink-0 text-right tabular-nums disabled:opacity-40")}
                  />
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex flex-wrap gap-2">
            <input aria-label="Book" placeholder="Book, like FanDuel" autoComplete="off" maxLength={40} value={book} onChange={(e) => setBook(e.target.value)} className={cn(field, "min-w-0 flex-1 basis-40")} />
            <input aria-label="Stake in dollars" placeholder="Stake, $" inputMode="decimal" autoComplete="off" value={stake} onChange={(e) => setStake(e.target.value)} className={cn(field, "w-28")} />
          </div>
          <p className="mt-2 text-[13px] leading-[1.45] text-ink-3">More than one leg is logged as one parlay. Prices are each leg on its own, as your book shows it.</p>
          <div className="mt-3 flex items-center gap-3">
            <button type="button" onClick={save} disabled={saving} className="press flex h-11 items-center rounded-full bg-ink px-5 text-[15px] font-medium text-bg disabled:opacity-50">
              {saving ? "Saving…" : "Log it"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="flex h-11 items-center px-2 text-[13px] text-ink-3 underline underline-offset-2">
              Cancel
            </button>
          </div>
        </fieldset>
      )}
      {note && !note.ok && (
        <p role="alert" className="mt-2 text-[13px] text-no">
          {note.text}
        </p>
      )}
    </div>
  );
}
