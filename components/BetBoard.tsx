"use client";

import { CheckIcon, ExportIcon, PlusIcon, StackIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { invitePickAction } from "@/app/actions";
import { DUR, EASE_OUT } from "@/lib/motion";
import { BLANK_LINE, LineSheet, PendingLines, draftFrom, type LineDraft, type PendingLine } from "./LinePanel";
import { fmtSideLabel } from "@/lib/market-view";
import { PARLAY_MIN_LEGS, legPhrase } from "@/lib/parlay";
import { MarketTile } from "./market/MarketTile";
import { ParlaySheet } from "./market/ParlaySheet";
import { PickSlip, SlipRail, type SlipLeg } from "./market/PickSlip";
import { PriceLadder, type OfferedLine } from "./market/PriceLadder";
import { SettleRule } from "./market/SettleRule";
import type { MarketView } from "./market/types";
import { ShareActions, useShareLink } from "./ShareBar";

/**
 * The bet page's interactive core (§4.2-4.3, §4.7): the market list with friends' price ladders,
 * the pick slip (bottom sheet on phones, sticky rail on desktop), Make a line, and proposed lines.
 * Server-rendered sections are passed in as `before` / `after` so the two-pane layout holds them.
 */
export function BetBoard({
  markets,
  offeredById,
  pending,
  status,
  loggedIn,
  meId,
  slug,
  betId,
  isCreator,
  canSwitchStake = false,
  lineMode,
  creatorName,
  audience,
  stakeType,
  stakeAmount,
  vig = 0,
  stakeSummaryLine,
  stakeText,
  shareUrl,
  title,
  imageUrl,
  initialPick,
  invite,
  initialToast,
  before,
  after,
  railIdle,
  personIds,
}: {
  markets: MarketView[];
  offeredById: Record<string, string>;
  pending: PendingLine[];
  status: string;
  loggedIn: boolean;
  meId: string | null;
  slug: string;
  betId: string;
  isCreator: boolean;
  /** the viewer is the creator and nobody else has picked yet: the slip may offer "Switch to points" */
  canSwitchStake?: boolean;
  lineMode: string;
  creatorName: string;
  audience: string;
  stakeType: string;
  /** null for viewers who can't see amounts (§4.6): the server doesn't send it */
  stakeAmount: number | null;
  /** the bet's margin, so the parlay slip prices a combination exactly as the server will */
  vig?: number;
  stakeSummaryLine: string;
  /** a custom stake's text, sent only to viewers who may see amounts (null otherwise) */
  stakeText?: string | null;
  shareUrl: string;
  title: string;
  imageUrl: string;
  initialPick?: string | null;
  /** signed-in visitor on a valid invite token (§4.12 state 6): one tap locks, no slip */
  invite?: { token: string; oneTap: boolean; expired: boolean; heldOutcomeId: string | null } | null;
  /** e.g. "You're in on Over 3.5." after a held pick locked at sign-up */
  initialToast?: string | null;
  before?: ReactNode;
  after?: ReactNode;
  /** desktop slip when nothing is selected: who's on each side and the line history (server-rendered, §4.14) */
  railIdle?: ReactNode;
  /** lowercased username -> user id for the people this page already names (side monogram colors) */
  personIds?: Record<string, string>;
}) {
  const open = status === "OPEN";
  const reduce = useReducedMotion();
  const [sel, setSel] = useState<{ marketId: string; outcomeId: string; seenOdds: number } | null>(() => {
    if (!initialPick || !open) return null;
    const m = markets.find((x) => x.outcomes.some((o) => o.id === initialPick));
    const o = m?.outcomes.find((x) => x.id === initialPick);
    return m && o && !m.myOutcomeId ? { marketId: m.id, outcomeId: o.id, seenOdds: o.odds } : null;
  });
  const [ticket, setTicket] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(initialToast ?? null);
  const router = useRouter();
  const [locking, startLock] = useTransition();
  const [lockingId, setLockingId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  useEffect(() => {
    // Drop ?in=1 so a reload doesn't replay the toast.
    if (!initialToast) return;
    const u = new URL(window.location.href);
    if (u.searchParams.has("in")) {
      u.searchParams.delete("in");
      window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
    }
  }, [initialToast]);
  const [sheet, setSheet] = useState<{ draft: LineDraft; counter: PendingLine | null } | null>(null);
  const [parlayOpen, setParlayOpen] = useState(false);
  // A parlay needs two or more lines that are not parlays themselves and are still undecided.
  const canParlay = open && !invite?.oneTap && markets.filter((m) => !m.parlay && !m.result).length >= PARLAY_MIN_LEGS;
  const { share } = useShareLink(shareUrl, title, imageUrl);

  // Resolve the leg against fresh props so a price move shows up in the slip.
  const leg: SlipLeg | null = useMemo(() => {
    if (!sel) return null;
    const market = markets.find((m) => m.id === sel.marketId);
    const outcome = market?.outcomes.find((o) => o.id === sel.outcomeId);
    return market && outcome ? { market, outcome, seenOdds: sel.seenOdds } : null;
  }, [sel, markets]);

  useEffect(() => {
    if (!ticket) return;
    const t = setTimeout(() => setTicket(null), 5000);
    return () => clearTimeout(t);
  }, [ticket]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const pick = useCallback(
    (marketId: string, outcomeId: string) => {
      const m = markets.find((x) => x.id === marketId);
      const o = m?.outcomes.find((x) => x.id === outcomeId);
      if (!m || !o || !open || m.myOutcomeId || m.result) return;
      if (invite?.oneTap) {
        // Invite, signed in, no pick yet: the tap is the lock.
        if (locking) return;
        setInviteError(null);
        setLockingId(outcomeId);
        startLock(async () => {
          const r = await invitePickAction({ slug, token: invite.token, outcomeId, localHour: new Date().getHours() });
          setLockingId(null);
          if ("ok" in r) setToast(`You're in on ${r.side}.`);
          else if ("error" in r) setInviteError(r.error);
          router.refresh();
        });
        return;
      }
      setTicket(null);
      setSel((s) => (s?.outcomeId === outcomeId ? null : { marketId, outcomeId, seenOdds: o.odds }));
    },
    [markets, open, invite, locking, slug, router],
  );

  const offeredFor = (m: MarketView): OfferedLine[] =>
    markets
      .filter((x) => x.id !== m.id && x.offeredBy && x.kind === m.kind && (x.line ?? null) === (m.line ?? null))
      .filter((x) => x.outcomes.some((o) => m.outcomes.some((mo) => mo.label.trim().toLowerCase() === o.label.trim().toLowerCase())))
      .map((x) => ({ marketId: x.id, offeredBy: x.offeredBy!, outcomes: x.outcomes, picks: x.picks }));

  const extraLines = markets.some((m) => m.offeredBy);
  const joinHref = `/welcome?next=${encodeURIComponent(`/b/${slug}`)}`;
  const makeFrom = (m?: MarketView) => setSheet({ draft: m ? draftFrom(m) : BLANK_LINE, counter: null });

  const tile = (m: MarketView, hero: boolean) => (
    <MarketTile
      market={m}
      hero={hero}
      hideLabel={hero && m.label.trim() === title.trim()}
      flush
      personIds={personIds}
      open={open}
      meId={meId}
      offeredById={offeredById[m.id]}
      selectedOutcomeId={invite?.oneTap ? (lockingId ?? invite.heldOutcomeId) : sel?.outcomeId}
      onPick={(oid) => pick(m.id, oid)}
      dimmed={status === "VOID"}
    >
      {m.parlay && m.parlay.legs.length > 0 && (
        <ul className="mt-3 space-y-1 text-[13px] leading-5 text-ink-2" aria-label="Legs">
          {m.parlay.legs.map((l, i) => (
            <li key={i} className="flex items-baseline gap-2">
              <span className="num w-4 shrink-0 text-ink-3">{i + 1}</span>
              <span className="min-w-0 truncate">{fmtSideLabel(legPhrase(l))}</span>
            </li>
          ))}
        </ul>
      )}
      {open && (
        // A parlay's price is its legs': there is no rival line to make on it.
        <PriceLadder market={m} offered={offeredFor(m)} canTake={!m.myOutcomeId} onTake={pick} onMake={loggedIn && !m.parlay ? () => makeFrom(m) : undefined} hasExtraLines={extraLines} />
      )}
    </MarketTile>
  );

  // The lead market is the hero, once. Proposed lines and the other markets follow as hairline sections.
  const list = (
    <div className="mt-8">
      {invite?.oneTap && (
        <div className="mb-5" aria-live="polite">
          {invite.expired ? (
            <>
              <p className="text-[15px] text-ink">This hold expired.</p>
              <p className="mt-1 text-[13px] text-ink-2">Pick a side again.</p>
            </>
          ) : (
            <p className="text-[15px] text-ink-2">{locking ? "Locking it in…" : "Pick a side to lock it in."}</p>
          )}
          {inviteError && <p className="mt-1 text-[13px] text-no">{inviteError}</p>}
        </div>
      )}
      {markets[0] && tile(markets[0], true)}
      {pending.length > 0 && (
        <div className="mt-6 border-t border-line pt-5">
          {isCreator && <h2 className="mb-1 text-[13px] text-ink-3">Waiting on you</h2>}
          <PendingLines lines={pending} isCreator={isCreator} open={open} creatorName={creatorName} onCounter={(l) => setSheet({ draft: draftFrom({ ...l, outcomes: l.outcomes }), counter: l })} onToast={setToast} />
        </div>
      )}
      {markets.slice(1).map((m) => (
        <div key={m.id} className="mt-5 border-t border-line pt-5">
          {tile(m, false)}
        </div>
      ))}
      {open && (
        <div className="mt-4 flex flex-wrap gap-2">
          {loggedIn ? (
            <button type="button" onClick={() => makeFrom()} className="chip">
              <PlusIcon size={14} aria-hidden />
              Add a line
            </button>
          ) : (
            <Link href={joinHref} className="chip">
              Join to add a line
            </Link>
          )}
          {canParlay && (
            <button type="button" onClick={() => (setSel(null), setParlayOpen(true))} className="chip">
              <StackIcon size={14} aria-hidden />
              Build a parlay
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className={leg ? "max-lg:pb-72" : undefined}>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-10">
        <div className="min-w-0">
          {before}
          {list}
          {after}
        </div>
        <SlipRail>
          {leg ? (
            <PickSlip leg={leg} variant="rail" stakeType={stakeType} stakeAmount={stakeAmount} stakeText={stakeText} loggedIn={loggedIn} slug={slug} switchBetId={canSwitchStake ? betId : null} onCancel={() => setSel(null)} onLocked={(t) => (setSel(null), setTicket(t))} />
          ) : ticket ? (
            <Ticket text={ticket} onShare={share} />
          ) : (
            <div>
              <p className="text-[17px] leading-6 tracking-[-0.01em] text-ink">{open ? "Pick a side" : status === "VOID" ? "Voided" : "Final"}</p>
              <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">{open ? "Tap a price to fill your slip. Odds lock at the price you see." : "This bet is closed."}</p>
              {railIdle}
              <p className="mt-5 border-t border-line pt-4 text-[13px] text-ink-2">{stakeSummaryLine}</p>
              {markets[0] && (
                <div className="mt-2">
                  <SettleRule text={markets[0].rule} />
                </div>
              )}
              <div className="mt-4">
                <ShareActions url={shareUrl} title={title} imageUrl={imageUrl} />
              </div>
            </div>
          )}
        </SlipRail>
      </div>

      <PickSlip leg={leg} variant="sheet" stakeType={stakeType} stakeAmount={stakeAmount} stakeText={stakeText} loggedIn={loggedIn} slug={slug} switchBetId={canSwitchStake ? betId : null} onCancel={() => setSel(null)} onLocked={(t) => (setSel(null), setTicket(t))} />

      {/* Phone: the slip collapses into a "You're in" ticket above the bottom nav. */}
      <AnimatePresence>
        {ticket && (
          <motion.div
            key="ticket"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DUR[3], ease: EASE_OUT }}
            className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md lg:hidden"
            role="status"
          >
            <div className="border border-line bg-surface-2/95 shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_12px_32px_-12px_rgb(0_0_0/0.7)] backdrop-blur-xl rounded-full py-1 pl-4 pr-2">
              <Ticket text={ticket} onShare={share} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.p
            key={toast}
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DUR[2], ease: EASE_OUT }}
            className="fixed inset-x-0 bottom-[calc(92px+env(safe-area-inset-bottom))] z-[80] mx-auto w-fit max-w-[calc(100vw-32px)] rounded-full bg-ink px-4 py-2.5 text-[13px] font-medium text-bg lg:bottom-8"
          >
            {toast}
          </motion.p>
        )}
      </AnimatePresence>

      <ParlaySheet
        open={parlayOpen && canParlay}
        onClose={() => setParlayOpen(false)}
        betId={betId}
        slug={slug}
        markets={markets}
        vig={vig}
        stakeType={stakeType}
        stakeAmount={stakeAmount}
        stakeText={stakeText}
        loggedIn={loggedIn}
        onLocked={(t) => (setParlayOpen(false), setTicket(t))}
      />

      <LineSheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        draft={sheet?.draft ?? BLANK_LINE}
        counter={sheet?.counter ?? null}
        betId={betId}
        isCreator={isCreator}
        lineMode={lineMode}
        creatorName={creatorName}
        audience={audience}
        onPosted={setToast}
      />
    </div>
  );
}

function Ticket({ text, onShare }: { text: string; onShare: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="flex min-w-0 items-center gap-2 text-[13px] text-ink">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink text-bg">
          <CheckIcon size={12} aria-hidden />
        </span>
        <span className="truncate">
          You&apos;re in · <span className="num">{text}</span>
        </span>
      </p>
      <button type="button" onClick={onShare} className="press flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2 text-[13px] text-ink-2 hover:text-ink">
        <ExportIcon size={16} aria-hidden />
        Share your pick
      </button>
    </div>
  );
}
