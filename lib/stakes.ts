export type StakeType = "MONEY" | "MEALS" | "CENTS" | "POINTS";

export const STAKES: Record<StakeType, { label: string; emoji: string; hint: string; defaultAmount: number }> = {
  MONEY: { label: "Money", emoji: "💵", hint: "Tracked only — settle up IRL", defaultAmount: 10 },
  MEALS: { label: "Meals", emoji: "🍔", hint: "Loser buys", defaultAmount: 1 },
  CENTS: { label: "Cents", emoji: "🪙", hint: "Penny stakes", defaultAmount: 25 },
  POINTS: { label: "For fun", emoji: "⚡", hint: "Bragging-rights points", defaultAmount: 100 },
};

export const STAKE_TYPES = Object.keys(STAKES) as StakeType[];

export function isStakeType(s: string): s is StakeType {
  return s in STAKES;
}

const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));

/** Format an amount in a stake type. signed=true adds +/−. */
export function formatStake(amount: number, type: string, signed = false): string {
  const abs = Math.abs(amount);
  const sign = signed ? (amount > 0.004 ? "+" : amount < -0.004 ? "−" : "") : amount < 0 ? "−" : "";
  switch (type) {
    case "MONEY":
      return `${sign}$${abs < 100 && !Number.isInteger(abs) ? abs.toFixed(2) : trim(abs)}`;
    case "MEALS":
      return `${sign}${trim(abs)} meal${abs === 1 ? "" : "s"}`;
    case "CENTS":
      return `${sign}${trim(Math.round(abs))}¢`;
    default:
      return `${sign}${trim(Math.round(abs))} pts`;
  }
}
