export type Template = "VIDEO_GAME" | "SHOOTING" | "H2H" | "CUSTOM" | "ANY";

export type VideoGameInput = {
  template: "VIDEO_GAME";
  game: string; // e.g. "FC 26"
  playerA: string;
  playerB: string;
  teamA: string; // team id or free-text name
  teamB: string;
  skill: number; // -5..5, positive = player A better
  h2hWins?: number; // A's wins vs B
  h2hGames?: number;
};

export type ShootingInput = {
  template: "SHOOTING";
  shotType: string; // "threes", "free throws"
  playerA: string;
  playerB: string;
  aMade: number;
  aAttempts: number;
  bMade: number;
  bAttempts: number;
  shotsEach: number; // attempts each in the challenge
};

export type H2HInput = {
  template: "H2H";
  activity: string;
  playerA: string;
  playerB: string;
  wins: number; // A's wins
  games: number;
  skill: number; // -5..5 adjustment
  bestOf: number; // 1, 3, 5, 7
};

export type CustomInput = {
  template: "CUSTOM";
  question: string;
  sideA: string;
  sideB: string;
  gut: number; // 0..100 probability for side A
};

/** Natural-language "bet on anything": the AI (or the fallback parser) produced the markets. */
export type AnyInput = {
  template: "ANY";
  prompt: string;
  participants: string[];
  category: string;
};

export type BetInput = VideoGameInput | ShootingInput | H2HInput | CustomInput | AnyInput;

export type MarketKind = "moneyline" | "total" | "prop" | "custom" | "winner";

export type Outcome = {
  key: string;
  label: string;
  /** Fair probability (0..1). */
  prob: number;
  /** American odds (may include vig). */
  odds: number;
};

/**
 * Where a market's odds came from (persisted per Market):
 * live = a reference line (The Odds API), ai = OpenAI, math = the engine, user = a user-set or accepted line.
 */
export const MARKET_ODDS_SOURCES = ["live", "ai", "math", "user"] as const;
export type MarketOddsSource = (typeof MARKET_ODDS_SOURCES)[number];

export type Market = {
  key: string;
  kind: MarketKind;
  label: string;
  line?: number;
  outcomes: Outcome[];
  /** For totals: pmf over 0..n so the line can be moved client-side without re-running the model. */
  dist?: number[];
  /** Noun for totals, e.g. "goals", "makes". */
  unit?: string;
  /** Where the odds came from. Missing means "math". */
  oddsSource?: MarketOddsSource;
  /** Fixed price: picks never move this line. Stored as Market.fixed (see isFixedLine in ./live). */
  fixed?: boolean;
  /**
   * Parlay markets only: the lines it rides on, as { key: another market's key on this bet, outcome:
   * the outcome key backed }. Stored as Market.legs; its result follows its legs (lib/parlay.ts).
   */
  legs?: { key: string; outcome: string }[];
};

export type Research = {
  summary: string;
  sources: { title: string; url: string }[];
  /** VIDEO_GAME: override ratings. */
  teamA?: { name: string; att: number; mid: number; def: number };
  teamB?: { name: string; att: number; mid: number; def: number };
  /** SHOOTING: base rate for the shot type, used as a prior. */
  baseRate?: number;
  /** CUSTOM: probability of side A. */
  probabilityA?: number;
};

export type OddsSource = "math" | "research+math" | "ai" | "ai+web";

export type OddsResult = {
  markets: Market[];
  why: string[];
  source: OddsSource;
  research?: Research | null;
};

/** What the "bet on anything" box produces. */
export type ParsedBet = OddsResult & {
  title: string;
  category: string;
  participants: string[];
  input: BetInput;
};
