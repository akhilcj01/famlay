"use client";

import { CaretDownIcon } from "@phosphor-icons/react";
import type { StakePillProps, VoiceStake } from "./types";

const TYPE: Record<VoiceStake["type"], string> = { POINTS: "Points", MEALS: "Meals", CENTS: "Cents", BRAGGING: "Bragging rights" };
const ORDER: VoiceStake["type"][] = ["BRAGGING", "POINTS", "MEALS", "CENTS"];

function amountText(s: VoiceStake): string | null {
  if (s.amount == null || s.type === "BRAGGING") return null;
  if (s.type === "MEALS") return `${s.amount} ${s.amount === 1 ? "meal" : "meals"}`;
  if (s.type === "CENTS") return `${s.amount}¢`;
  return `${s.amount} pts`;
}

/** The stake as one pill; tap cycles the type. Private create surface only, never on share pages. */
export function StakePill({ stake, onChange }: StakePillProps) {
  const s = stake ?? { type: "BRAGGING" as const };
  const amt = amountText(s);
  const next = () => onChange?.({ type: ORDER[(ORDER.indexOf(s.type) + 1) % ORDER.length], amount: s.amount });
  return (
    <button type="button" className="chip" onClick={next} disabled={!onChange} aria-label={`Stake: ${TYPE[s.type]}${amt ? `, ${amt}` : ""}${onChange ? ". Change" : ""}`}>
      <span className={amt ? "text-ink-3" : "text-ink"}>{TYPE[s.type]}</span>
      {amt && <span className="num text-ink">{amt}</span>}
      {onChange && <CaretDownIcon size={12} aria-hidden className="text-ink-3" />}
    </button>
  );
}
