export type StakeType = "MONEY" | "MEALS" | "CENTS" | "POINTS";

/** Disclaimer shown on every IOU stake (money, meals, cents). */
export const IOU_DISCLAIMER = "IOU, not real money";

export const STAKES: Record<StakeType, { label: string; emoji: string; hint: string; defaultAmount: number; iou: boolean }> = {
  POINTS: { label: "Bragging rights", emoji: "⚡", hint: "Points for the leaderboard", defaultAmount: 100, iou: false },
  MONEY: { label: "Money", emoji: "💵", hint: `${IOU_DISCLAIMER}. Settle up off the app`, defaultAmount: 10, iou: true },
  MEALS: { label: "Meals", emoji: "🍔", hint: `${IOU_DISCLAIMER}. Loser buys`, defaultAmount: 1, iou: true },
  CENTS: { label: "Cents", emoji: "🪙", hint: `${IOU_DISCLAIMER}. Penny stakes`, defaultAmount: 25, iou: true },
};

/** Bragging rights is the default everywhere a bet is created (legal-notes, DIRECTION principle 8). */
export const DEFAULT_STAKE_TYPE: StakeType = "POINTS";
export const defaultStake = (): { stakeType: StakeType; stakeAmount: number } => ({
  stakeType: DEFAULT_STAKE_TYPE,
  stakeAmount: STAKES[DEFAULT_STAKE_TYPE].defaultAmount,
});

/** Bragging rights first, then the IOU stakes. */
export const STAKE_TYPES = Object.keys(STAKES) as StakeType[];
export const isIouStake = (t: string) => isStakeType(t) && STAKES[t].iou;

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
