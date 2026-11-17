export type StakeType = "MONEY" | "MEALS" | "CENTS" | "POINTS" | "CUSTOM";

/** Disclaimer shown on every IOU stake (money, meals, cents). */
export const IOU_DISCLAIMER = "IOU, not real money";

/**
 * `count`: a whole-unit stake (meals, chores...). Nobody owes 0.28 of a meal, so the odds set how many
 * whole units each side puts up (countTerms). Money, cents and points are divisible and keep decimals.
 */
export const STAKES: Record<StakeType, { label: string; hint: string; defaultAmount: number; iou: boolean; count: boolean }> = {
  POINTS: { label: "Bragging rights", hint: "Points for the leaderboard", defaultAmount: 100, iou: false, count: false },
  MONEY: { label: "Money", hint: `${IOU_DISCLAIMER}. Settle up off the app`, defaultAmount: 10, iou: true, count: false },
  MEALS: { label: "Meals", hint: `${IOU_DISCLAIMER}. Loser buys`, defaultAmount: 1, iou: true, count: true },
  CENTS: { label: "Cents", hint: `${IOU_DISCLAIMER}. Penny stakes`, defaultAmount: 25, iou: true, count: false },
  // Anything the creator types ("loser washes the car"). A count stake that never scales: exactly 1 each way.
  CUSTOM: { label: "Something else", hint: `${IOU_DISCLAIMER}. Loser owes it`, defaultAmount: 1, iou: true, count: true },
};

/** The free-text stake: Bet.stakeLabel says what it is; the amount is always 1. */
export const CUSTOM_STAKE = "CUSTOM";
export const isCustomStake = (t: string) => t === CUSTOM_STAKE;
export const STAKE_LABEL_MIN = 2;
export const STAKE_LABEL_MAX = 60;
/** What a custom stake is called where its text may not show (outsiders) or is missing. */
export const CUSTOM_STAKE_GENERIC = "A favor";

/**
 * A custom stake's text as stored: one line, control and invisible format characters dropped, runs
 * of whitespace collapsed, trimmed. Null when what is left is shorter than 2 or longer than 60
 * characters (callers reject; nothing is silently cut).
 */
export function cleanStakeLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw
    .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ")
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const n = [...s].length;
  return n >= STAKE_LABEL_MIN && n <= STAKE_LABEL_MAX ? s : null;
}

/** The stored label for a stake: the cleaned text for CUSTOM, null for every other type (a stray label is ignored). */
export function stakeLabelFor(stakeType: string, raw: unknown): string | null {
  return isCustomStake(stakeType) ? cleanStakeLabel(raw) : null;
}

/** A custom stake's text for people on the bet; "A favor" when it was never loaded. */
export const customStakeText = (label: string | null | undefined) => label?.trim() || CUSTOM_STAKE_GENERIC;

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

/** Whole-unit stake (meals, chores): amounts are integers and the odds set the split. */
export const isCountStake = (t: string) => isStakeType(t) && STAKES[t].count;

/** How far rounding may push a count stake's ratio from fair before the slip suggests points. */
export const COUNT_RATIO_TOLERANCE = 0.25;

/** A count stake's base: whole units, at least 1. This is what the short side of every pick puts up or wins. */
export const countBase = (amount: number) => Math.max(1, Math.round(Number.isFinite(amount) ? amount : 1));

export type StakeTerms = {
  /** What the picker puts up (and owes if they lose). */
  risk: number;
  /** What the picker collects if they win. */
  win: number;
  /** Whole units (count stakes only). */
  whole: boolean;
  /** Rounding pushed the ratio more than 25% from fair: the slip offers "Switch to points". */
  suggestPoints: boolean;
};

/**
 * Stake math for one pick at locked American odds. Money/points/cents: risk the stake, win stake ×
 * profit at the odds (decimals kept). Count stakes: the short side puts up or wins `base` units and the
 * long side the fair ratio rounded to whole units, minimum 1 a side. At -362 with 1 meal the favorite
 * puts up 4 meals to win 1 (3.62:1 rounds to 4:1); at +362 the dog puts up 1 to win 4.
 * Custom stakes are the exception: always 1 to win 1, whatever the odds or the stored amount.
 */
export function stakeTerms(amount: number, odds: number, stakeType: string): StakeTerms {
  // A custom stake is the stated thing, once: the odds never scale it ("4 car washes" is not a thing).
  if (isCustomStake(stakeType)) return { risk: 1, win: 1, whole: true, suggestPoints: false };
  const fair = odds === 0 ? 1 : odds > 0 ? odds / 100 : 100 / -odds; // profit per unit risked
  if (!isCountStake(stakeType)) return { risk: amount, win: amount * fair, whole: false, suggestPoints: false };
  const base = countBase(amount);
  const fav = fair < 1;
  const long = Math.max(1, Math.round(base * (fav ? 1 / fair : fair)));
  const risk = fav ? long : base;
  const win = fav ? base : long;
  // Compare as long:short (3.62:1 vs 4:1) so favorites and dogs are judged the same way.
  const fairRatio = fav ? 1 / fair : fair;
  const ratio = fav ? risk / win : win / risk;
  return { risk, win, whole: true, suggestPoints: Math.abs(ratio / fairRatio - 1) > COUNT_RATIO_TOLERANCE };
}

/**
 * Split `total` whole units in proportion to `weights` (largest remainder; ties go to the earlier
 * entry), never giving an entry more than its cap. Used so count-stake debts are whole.
 */
export function apportionWhole(total: number, weights: number[], caps: number[] = weights.map(() => Infinity)): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(total > 0) || !(sum > 0)) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map((x, i) => Math.min(Math.floor(x + 1e-9), caps[i]));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, r: x - Math.floor(x + 1e-9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  while (left > 0) {
    let gave = false;
    for (const { i } of order) {
      if (left <= 0) break;
      if (out[i] < caps[i]) {
        out[i]++;
        left--;
        gave = true;
      }
    }
    if (!gave) break;
  }
  return out;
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
    case "CUSTOM":
      // Custom stakes can't be summed into one thing ("a beer" + "wash the car"), so totals count favors.
      return `${sign}${trim(Math.round(abs))} favor${Math.round(abs) === 1 ? "" : "s"}`;
    default:
      return `${sign}${trim(Math.round(abs))} pts`;
  }
}
