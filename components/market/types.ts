/** View models for the market UI. Built server-side in app/b/[slug]/page.tsx, or from a parsed draft in the composer. */
export type Person = { id: string; username: string };

export type OutcomeView = {
  id: string;
  key: string;
  label: string;
  prob: number;
  odds: number;
  /** probability history from OddsTick, oldest first. Empty when there's none. */
  history: number[];
  pickers: Person[];
};

export type MarketView = {
  id: string;
  /** Market.key: what a parlay's legs point at (the bet page sends it; composer previews have none) */
  key?: string;
  label: string;
  kind: string;
  line: number | null;
  /** settled outcome key, "PUSH", or null */
  result: string | null;
  /** "Live", "AI line", "Model line", "Set by TJ" */
  sourceTag: string;
  /** friend who offered this line (not the creator), when it's theirs */
  offeredBy: string | null;
  /** "Settles on: … Creator confirms." */
  rule: string;
  outcomes: OutcomeView[];
  myOutcomeId: string | null;
  /** price the viewer locked at */
  myOdds: number | null;
  /** every pick on this market with the price it locked at (for the friends ladder) */
  picks: { outcomeId: string; odds: number; user: Person }[];
  /** set when this market is a parlay: the lines it rides on, and its leg set as one comparable key (lib/parlay.ts legSetKey) */
  parlay?: { legs: { marketLabel: string; outcomeLabel: string; kind: string }[]; legKey: string } | null;
};
