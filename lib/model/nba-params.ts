/**
 * The NBA projection's settings as frozen by the backtest (scripts/model/backtest-nba.mts), and
 * what the held-out season said about them. Written by hand from the backtest's output: changing a
 * number here without a new backtest is how a model quietly stops being tested.
 */
import type { Params } from "./nba";

/*
 * Backtest of 2026-11-23 (tuned on 2025-26, scored once on 2026-27 through Nov 22, Kalshi's last
 * pre-tip quotes, fees in):
 *   held-out log loss: market 0.4727, projection alone 0.4780, best blend (5% projection) 0.4723
 *   bets clearing a 5% edge at the ask after fees: none.  Not trusted.
 * The projection is calibrated on its own (it says 50%, it happens 50%) but the market already knows
 * what it knows. Prices drifted slightly toward its side in the five hours before tip-off (+0.6
 * points), which is worth testing forward on earlier prices, not on this season again.
 */

export const NBA_FROZEN: {
  params: Params;
  /** Weight on the model against the market (0 is the market alone). */
  blend: number;
  /** Edge over the price, fees included, needed to call it a bet. */
  edgeBar: number;
  /** Whether the held-out season showed the model adding to the market: until it does, Fam shows the projection but keeps to the market's chance. */
  trusted: boolean;
} = {
  params: { rateHalfLife: 14, minutesHalfLife: 7, shrink: 25, share: 0.5, opponent: 0.6, fill: 0.6, carry: 0.5, home: 0.015, tired: 0.06, size: { points: 1000, rebounds: 30, assists: 25, threes: 15, steals: 8, blocks: 6 }, unit: { points: 3 } },
  blend: 0.05,
  edgeBar: 0.05,
  trusted: false,
};
