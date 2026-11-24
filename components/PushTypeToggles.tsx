"use client";

import { BandaidsIcon, ChartLineUpIcon, CheckCircleIcon, EnvelopeSimpleIcon, GavelIcon, HandshakeIcon, SealCheckIcon, LightningIcon, ReceiptIcon, TagIcon, UserPlusIcon, WarningCircleIcon, type Icon } from "@phosphor-icons/react";
import { useId, useState, useTransition } from "react";
import { setPushPrefAction } from "@/app/actions";
import type { ToggleType } from "@/lib/notify-prefs";
import { cn } from "@/lib/util";

type Row = { type: ToggleType; label: string; description: string; push: boolean };

const ICONS: Record<ToggleType, Icon> = {
  invited_to_bet: EnvelopeSimpleIcon,
  friend_joined: UserPlusIcon,
  other_side_taken: HandshakeIcon,
  result_proposed: GavelIcon,
  bet_settled: SealCheckIcon,
  picks_ready: ChartLineUpIcon,
  pick_out: BandaidsIcon,
  live_spot: LightningIcon,
  results_ready: CheckCircleIcon,
  price_alert: TagIcon,
  slip_update: ReceiptIcon,
};

/**
 * Per-type push switches: rows on the canvas, one per type, hairlines between. Each row is a
 * <label> pointing at its switch, so the whole row toggles while the <button role="switch"> stays the
 * single control. Saved through a same-origin server action on change.
 */
export function PushTypeToggles({ rows }: { rows: Row[] }) {
  const [state, setState] = useState(() => Object.fromEntries(rows.map((r) => [r.type, r.push])) as Record<ToggleType, boolean>);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const toggle = (type: ToggleType, push: boolean) => {
    const prev = state[type];
    setState((s) => ({ ...s, [type]: push }));
    setError(null);
    start(async () => {
      const r = await setPushPrefAction({ type, push });
      if (!r?.ok) {
        setState((s) => ({ ...s, [type]: prev }));
        setError(r?.error ?? "Couldn't save. Try again.");
      }
    });
  };

  const uid = useId();

  return (
    <div data-testid="push-type-toggles">
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const on = state[r.type];
          const id = `${uid}-${r.type}`;
          const RowIcon = ICONS[r.type];
          return (
            <li key={r.type}>
              <label
                htmlFor={id}
                className={cn(
                  "flex min-h-14 items-center gap-3 py-2.5",
                  pending ? "cursor-not-allowed" : "cursor-pointer",
                )}
              >
                <RowIcon size={20} className="shrink-0 text-ink-2" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span id={`${id}-label`} className="block truncate text-[15px] leading-5 text-ink">
                    {r.label}
                  </span>
                  <span id={`${id}-desc`} className="mt-0.5 line-clamp-2 text-[13px] leading-[1.45] text-pretty text-ink-3">
                    {r.description}
                  </span>
                </span>
                <button
                  type="button"
                  role="switch"
                  id={id}
                  name={r.type}
                  aria-checked={on}
                  aria-labelledby={`${id}-label`}
                  aria-describedby={`${id}-desc`}
                  disabled={pending}
                  onClick={() => toggle(r.type, !on)}
                  className="press group -mr-2 flex h-11 w-14 shrink-0 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-6 w-10 items-center rounded-full border p-0.5 transition-colors duration-[var(--dur-2)] ease-[var(--ease-out)] motion-reduce:transition-none",
                      on ? "border-ink bg-ink" : "border-line-strong bg-surface-3",
                    )}
                  >
                    <span
                      className={cn(
                        "size-[18px] rounded-full transition-transform duration-[var(--dur-2)] ease-[var(--ease-out)] motion-reduce:transition-none",
                        on ? "translate-x-4 bg-bg" : "translate-x-0 bg-ink-2",
                      )}
                    />
                  </span>
                </button>
              </label>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-[13px] text-no">
          <WarningCircleIcon size={16} className="shrink-0" aria-hidden />
          {error}
        </p>
      )}
    </div>
  );
}
