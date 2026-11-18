"use client";

import { SignInIcon, UserIcon } from "@phosphor-icons/react";
import { motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useId, useMemo, useState, useTransition } from "react";
import { holdPickAction, signInAction, signUpAction, type ActionResult } from "@/app/actions";
import { AgeGateFields } from "@/components/AuthForm";
import { MarketTile } from "@/components/market/MarketTile";
import { Monogram } from "@/components/market/Monogram";
import { Sheet } from "@/components/market/Sheet";
import type { MarketView } from "@/components/market/types";
import { fmtOdds, fmtSideLabel } from "@/lib/market-view";
import { DUR } from "@/lib/motion";
import { cn } from "@/lib/util";

export type InviteHold = { state: "pick" } | { state: "held"; holdId: string; outcomeId: string; expiresAt: string } | { state: "expired" };

/** "Expires in 23h 59m": whole minutes, no seconds, no urgency (§4.12 motion). */
export function expiresIn(expiresAt: string | Date, now: number): string {
  const ms = Math.max(0, new Date(expiresAt).getTime() - now);
  const m = Math.floor(ms / 60_000);
  return `Expires in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/**
 * The logged-out invite landing on /b/{slug}?s={token} (DIRECTION §4.12 A, states 1-4).
 * Tap a side -> a 24h server-side hold + the sign-up sheet over the bet. "Create account" (tap 2)
 * redeems the hold inside signUpAction. Sign in flips the sheet and keeps the hold.
 */
export function InviteLanding({
  slug,
  token,
  inviter,
  inviterParam,
  title,
  stakeChip,
  iouNote,
  market,
  notes,
  moreLines,
  initialHold,
  serverNow,
}: {
  slug: string;
  token: string;
  inviter: { id: string; username: string } | null;
  /** the raw ?i= value, carried into sign-up so friend_joined can credit the inviter */
  inviterParam: string | null;
  title: string;
  stakeChip: string;
  iouNote: string | null;
  market: MarketView;
  notes: Record<string, string>;
  moreLines: number;
  initialHold: InviteHold;
  serverNow: number;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [hold, setHold] = useState<InviteHold>(initialHold);
  const [pendingSide, setPendingSide] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | "signup" | "signin">(null);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [holding, startHold] = useTransition();
  const [now, setNow] = useState(serverNow);

  // Countdown: about once a minute.
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const selected = pendingSide ?? (hold.state === "held" ? hold.outcomeId : null);
  // Two or three sides fit the dock as take buttons; longer lists keep the tile as the only picker.
  const dockSides = market.outcomes.length >= 2 && market.outcomes.length <= 3;
  const side = useMemo(() => {
    const o = market.outcomes.find((x) => x.id === selected);
    return o ? fmtSideLabel(o.label) : null;
  }, [market.outcomes, selected]);

  const tapSide = useCallback(
    (outcomeId: string) => {
      setHoldError(null);
      setPendingSide(outcomeId);
      setSheet("signup");
      startHold(async () => {
        const r = await holdPickAction({ slug, token, outcomeId, inviter: inviterParam ?? undefined, localHour: new Date().getHours() });
        if ("error" in r && r.error) {
          setHoldError("Couldn't hold your pick. Try again.");
          setPendingSide(null);
          return;
        }
        if (r.state === "held") {
          setHold({ state: "held", holdId: r.hold.id, outcomeId: r.hold.outcomeId, expiresAt: r.hold.expiresAt });
          setPendingSide(null);
        } else {
          // locked, invalid (rotated) or already signed in: the server page knows which state to show.
          setSheet(null);
          router.refresh();
        }
      });
    },
    [slug, token, inviterParam, router],
  );

  const closeSheet = useCallback(() => {
    setSheet(null);
    if (hold.state === "held") setAnnounce("Your pick is held for 24 hours.");
  }, [hold.state]);

  // Side monograms take the color of a person the landing already names (the inviter, people on the bet).
  const personIds = useMemo(() => {
    const ids: Record<string, string> = {};
    for (const u of [...market.picks.map((p) => p.user), ...(inviter ? [inviter] : [])]) ids[u.username.trim().toLowerCase()] = u.id;
    return ids;
  }, [market.picks, inviter]);

  const next = `/b/${slug}?s=${encodeURIComponent(token)}${inviterParam ? `&i=${encodeURIComponent(inviterParam)}` : ""}`;

  return (
    <div data-invite-landing className="lg:mx-auto lg:w-[560px]">
      {/* Top-right "Sign in" sits in the app header slot (the header's Join is hidden on this page). */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-40">
        <div className="mx-auto flex h-[52px] max-w-md items-center justify-end px-4 lg:max-w-[1040px] lg:px-6">
          <button type="button" onClick={() => setSheet("signin")} className="press pointer-events-auto flex h-11 items-center gap-1.5 rounded-full px-2 text-[13px] text-ink-2 hover:text-ink">
            <SignInIcon size={18} aria-hidden />
            Sign in
          </button>
        </div>
      </div>

      <p className="flex items-center gap-2 pt-2 text-[13px] leading-5 text-ink-2">
        {inviter ? (
          <Monogram id={inviter.id} name={inviter.username} size={24} />
        ) : (
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-2 text-ink-3" aria-hidden>
            <UserIcon size={14} />
          </span>
        )}
        <span>{inviter ? `${inviter.username} invited you` : "A friend invited you"}</span>
      </p>

      <div className="mt-4">
        <h1 className="title-lg line-clamp-3 text-balance">{title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="inline-flex h-6 items-center rounded-full border border-line px-2.5 text-[12px] text-ink-2">{stakeChip}</span>
          {iouNote && <span className="text-[12px] text-ink-3">{iouNote}</span>}
        </p>
        {/* One way to pick (§4.14): with 2-3 sides the action card's take buttons are the picker and the
            tile shows prices as quotes; longer lists keep the tile's own price buttons and no dock buttons. */}
        <MarketTile market={market} hero flush personIds={personIds} open selectedOutcomeId={selected} onPick={dockSides || holding ? undefined : tapSide} quoteOnly={dockSides} notes={notes} hideMeta className="mt-8" />
      </div>
      {moreLines > 0 && <p className="mt-4 border-t border-line pt-4 text-[13px] text-ink-3">{moreLines === 1 ? "1 more line" : `${moreLines} more lines`} on the bet once you&apos;re in.</p>}

      {/*
        Bottom action dock (§4.12 A, §4.13). Sticky: it sits in the flow right under the tile
        (no dead gap) and pins to the bottom edge only when the tile runs long, so the primary action
        stays in reach, Novig-style: the sides again as two big take
        buttons (or "Lock in {side}" once held), the helper line, the secondary link and the legal
        line, in that order of weight. At lg it sits in the flow under the tile.
      */}
      <div
        data-invite-actions
        className="border border-line bg-surface-2/95 shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_12px_32px_-12px_rgb(0_0_0/0.7)] backdrop-blur-xl sticky bottom-[max(12px,env(safe-area-inset-bottom))] z-30 mt-6 rounded-[14px] px-4 pb-2 pt-3.5 lg:static"
      >
        <div className="mx-auto max-w-md lg:max-w-none" aria-live="polite">
          {holdError ? (
            <p className="text-[13px] text-no">{holdError}</p>
          ) : hold.state === "held" && side ? (
            <motion.div initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR[3] }}>
              <p className="text-[15px] text-ink-2">
                Your pick: <span className="text-ink">{side}</span>. Lock it in with an account.
              </p>
              <p className="mt-0.5 text-[13px] text-ink-3">
                Your pick is held for 24h · <span className="num">{expiresIn(hold.expiresAt, now)}</span>
              </p>
              <button type="button" onClick={() => setSheet("signup")} className="press mt-3 h-12 w-full rounded-full bg-ink text-[15px] font-medium text-bg">
                Lock in {side}
              </button>
            </motion.div>
          ) : (
            <>
              {hold.state === "expired" && !pendingSide ? (
                <p className="text-[13px] text-ink">
                  This hold expired. <span className="text-ink-3">Pick a side again.</span>
                </p>
              ) : (
                <p className="text-[13px] text-ink-3">Pick a side to lock it in.</p>
              )}
              {dockSides && (
                <div className={cn("mt-2.5 grid gap-2", market.outcomes.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
                  {market.outcomes.map((o) => {
                    const on = selected === o.id;
                    return (
                      <button
                        key={o.id}
                        type="button"
                        onClick={() => tapSide(o.id)}
                        disabled={holding}
                        aria-pressed={on}
                        aria-label={`Pick ${fmtSideLabel(o.label)} at ${fmtOdds(o.odds)}`}
                        className={cn(
                          "press flex h-12 min-w-0 items-center justify-between gap-2 rounded-full border px-4 text-left transition-colors duration-[var(--dur-1)]",
                          on ? "border-ink bg-ink text-bg" : "border-line bg-surface-2 text-ink hover:bg-surface-3",
                        )}
                      >
                        <span className="truncate text-[14px] font-medium">{fmtSideLabel(o.label)}</span>
                        <span className={cn("num shrink-0 text-[13px]", on ? "text-bg/70" : "text-ink-2")}>{fmtOdds(o.odds)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          <p className="sr-only">{announce}</p>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4">
            {hold.state !== "held" ? (
              <button
                type="button"
                onClick={() => setSheet("signup")}
                className="-ml-1 min-h-11 rounded-full px-1 text-[13px] text-ink-2 decoration-line-strong underline-offset-4 transition-colors duration-[var(--dur-1)] hover:text-ink hover:underline focus-visible:underline"
              >
                Create account first
              </button>
            ) : (
              <span />
            )}
            <p className="pb-1.5 text-[11px] text-ink-3">For fun and IOU tracking only. No real-money gambling.</p>
          </div>
        </div>
      </div>

      <AuthSheet
        mode={sheet}
        onMode={setSheet}
        onClose={closeSheet}
        side={side}
        holdId={hold.state === "held" && !pendingSide ? hold.holdId : undefined}
        holding={holding}
        expiresAt={hold.state === "held" ? hold.expiresAt : null}
        now={now}
        next={next}
        slug={slug}
        token={token}
        inviterParam={inviterParam}
      />
    </div>
  );
}

const field = "mt-2 h-12 w-full rounded-[12px] border border-line bg-surface-2 px-4 text-[15px] outline-none transition-colors duration-[var(--dur-1)] placeholder:text-ink-3 focus:border-line-strong";
const lab = "text-[13px] text-ink-3";

/**
 * The account sheet over the bet (§4.12 state 2). Username, Email, Password (8+); no avatar.
 * "That email already has an account" flips to sign-in with the email and the hold kept.
 */
function AuthSheet({
  mode,
  onMode,
  onClose,
  side,
  holdId,
  holding,
  expiresAt,
  now,
  next,
  slug,
  token,
  inviterParam,
}: {
  mode: null | "signup" | "signin";
  onMode: (m: "signup" | "signin") => void;
  onClose: () => void;
  side: string | null;
  holdId?: string;
  holding: boolean;
  expiresAt: string | null;
  now: number;
  next: string;
  slug: string;
  token: string;
  inviterParam: string | null;
}) {
  const [upState, upAction, upPending] = useActionState<ActionResult, FormData>(signUpAction, undefined);
  const [inState, inAction, inPending] = useActionState<ActionResult, FormData>(signInAction, undefined);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [hour, setHour] = useState("");
  const [flipped, setFlipped] = useState(false);
  const id = useId();
  useEffect(() => setHour(String(new Date().getHours())), []);

  // Existing email: flip to sign-in, keep the email and the hold.
  useEffect(() => {
    if (upState?.code === "email_taken") {
      setFlipped(true);
      onMode("signin");
    }
  }, [upState, onMode]);

  const signup = mode === "signup";
  const pending = signup ? upPending : inPending;
  const state = signup ? upState : inState;
  const error = signup ? state?.error : (state?.error ?? (flipped ? "That email already has an account. Sign in instead." : null));
  const title = side ? (signup ? `Lock in ${side}: create your account` : `Lock in ${side}: sign in`) : signup ? "Create your account" : "Sign in";
  const busy = pending || holding;

  const hidden = (
    <>
      <input type="hidden" name="next" value={next} />
      {holdId && <input type="hidden" name="holdId" value={holdId} />}
      <input type="hidden" name="inviteSlug" value={slug} />
      <input type="hidden" name="inviteToken" value={token} />
      {inviterParam && <input type="hidden" name="inviter" value={inviterParam} />}
      {hour && <input type="hidden" name="localHour" value={hour} />}
    </>
  );

  return (
    <Sheet open={mode !== null} onClose={onClose} title={title} variant="dialog">
      {side && <p className="text-[13px] text-ink-3">{signup ? "Your pick locks in when you create your account." : "Your pick locks in when you sign in."}</p>}
      {side && expiresAt && (
        <p className="mt-1 text-[13px] text-ink-3" aria-live="polite">
          Your pick is held for 24h · <span className="num">{expiresIn(expiresAt, now)}</span>
        </p>
      )}
      <form key={mode ?? "x"} action={signup ? upAction : inAction} className="mt-4 space-y-4">
        {hidden}
        {signup && (
          <label className="block" htmlFor={`${id}-u`}>
            <span className={lab}>Username</span>
            <input
              id={`${id}-u`}
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              minLength={2}
              maxLength={20}
              autoComplete="username"
              data-autofocus
              className={field}
            />
          </label>
        )}
        <label className="block" htmlFor={`${id}-e`}>
          <span className={lab}>{signup ? "Email" : "Username or email"}</span>
          <input
            id={`${id}-e`}
            name="email"
            type={signup ? "email" : "text"}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete={signup ? "email" : "username"}
            autoCapitalize="none"
            inputMode={signup ? "email" : "text"}
            {...(!signup ? { "data-autofocus": true } : {})}
            className={field}
          />
        </label>
        <label className="block" htmlFor={`${id}-p`}>
          <span className={lab}>Password{signup ? " (8+)" : ""}</span>
          <input
            id={`${id}-p`}
            name="password"
            type="password"
            required
            minLength={signup ? 8 : 1}
            maxLength={128}
            autoComplete={signup ? "new-password" : "current-password"}
            className={field}
          />
        </label>
        {/* 18+ gate: sign-up only. The fields (dateOfBirth, ageConfirmed) are the shared ones from AuthForm. */}
        {signup && <AgeGateFields />}
        {error && (
          <p className="text-[13px] leading-[1.45] text-no" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy} className="press h-12 w-full rounded-full bg-ink text-[15px] font-medium text-bg disabled:opacity-60">
          {pending ? "One sec…" : holding ? "Holding your pick…" : signup ? "Create account" : "Sign in"}
        </button>
        <p className="text-[13px] text-ink-3">
          {signup ? "Have an account? " : "New here? "}
          <button type="button" onClick={() => onMode(signup ? "signin" : "signup")} className="min-h-11 text-ink underline decoration-line-strong underline-offset-4">
            {signup ? "Sign in" : "Create account"}
          </button>
        </p>
        {signup && (
          <p className="text-[12px] leading-[1.5] text-ink-3">
            By joining you agree to the{" "}
            <Link href="/terms" className="underline">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="underline">
              Privacy Policy
            </Link>
            . For fun and IOU tracking only. No real-money gambling.
          </p>
        )}
      </form>
    </Sheet>
  );
}
