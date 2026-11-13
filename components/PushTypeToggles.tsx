"use client";

import { useState, useTransition } from "react";
import { setPushPrefAction } from "@/app/actions";
import type { ToggleType } from "@/lib/notify-prefs";

type Row = { type: ToggleType; label: string; description: string; push: boolean };

/**
 * Per-type push switches. Deliberately plain (Design styles it later): one native checkbox with
 * role="switch" per type, saved through a same-origin server action on change.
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

  return (
    <div data-testid="push-type-toggles">
      <ul>
        {rows.map((r) => (
          <li key={r.type}>
            <label>
              <input type="checkbox" role="switch" name={r.type} checked={state[r.type]} disabled={pending} onChange={(e) => toggle(r.type, e.target.checked)} />{" "}
              <span>{r.label}</span>
            </label>
            <p>{r.description}</p>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
