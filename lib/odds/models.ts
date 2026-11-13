import { clampProb, formatPct, priceOutcomes } from "./american";
import { compare, convolve, binomialVector, fairHalfLine, mean, poissonVector, probOver } from "./distributions";
import { bayesianWinProb, h2hProbability, seriesGoesDistance, seriesWinProb, ELO_PER_SKILL_STEP } from "./h2h";
import { findTeam, genericTeam, type TeamRating } from "./teams";
import type { CustomInput, H2HInput, Market, OddsResult, Research, ShootingInput, VideoGameInput } from "./types";

const pct = (p: number) => formatPct(p, 0);

/** Build a 2- or 3-way market from fair probabilities. */
export function buildMarket(
  key: string,
  kind: Market["kind"],
  label: string,
  outcomes: { key: string; label: string; prob: number }[],
  vig: number,
  extra: Partial<Market> = {},
): Market {
  const priced = priceOutcomes(
    outcomes.map((o) => o.prob),
    vig,
  );
  return {
    key,
    kind,
    label,
    outcomes: outcomes.map((o, i) => ({ key: o.key, label: o.label, prob: priced[i].prob, odds: priced[i].odds })),
    ...extra,
  };
}

/** Over/under market from a pmf. */
export function totalMarket(key: string, label: string, dist: number[], line: number, unit: string, vig: number): Market {
  const over = probOver(dist, line);
  return buildMarket(
    key,
    "total",
    label,
    [
      { key: "over", label: `Over ${line}`, prob: over },
      { key: "under", label: `Under ${line}`, prob: 1 - over },
    ],
    vig,
    { line, dist, unit },
  );
}

/** Re-price a total market for a new line (used by the editor). */
export function repriceTotal(m: Market, line: number, vig: number): Market {
  if (!m.dist) return m;
  const base = m.label.replace(/\s*[\d.]+$/, "").trim();
  return totalMarket(m.key, `${base} ${line}`, m.dist, line, m.unit ?? "", vig);
}

// ---------------- Video game soccer (Poisson) ----------------

/** Average goals per side in a casual FC match between equal teams/players. */
export const BASE_GOALS = 1.55;
export const TEAM_COEF = 0.035; // per rating point of attack-vs-defense gap
export const SKILL_COEF = 0.14; // per slider notch

export function resolveTeam(nameOrId: string, override?: Research["teamA"]): TeamRating {
  const base = findTeam(nameOrId) ?? genericTeam(nameOrId || "Team");
  if (!override) return base;
  return {
    ...base,
    name: base.id === "custom" ? override.name || base.name : base.name,
    att: override.att,
    mid: override.mid,
    def: override.def,
    ovr: Math.round((override.att + override.mid + override.def) / 3),
  };
}

export function expectedGoals(a: TeamRating, b: TeamRating, skill: number): { lambdaA: number; lambdaB: number } {
  // Midfield matters a bit for chance creation: blend it into attack.
  const atkA = 0.75 * a.att + 0.25 * a.mid;
  const atkB = 0.75 * b.att + 0.25 * b.mid;
  const lambdaA = BASE_GOALS * Math.exp(TEAM_COEF * (atkA - b.def) + SKILL_COEF * skill);
  const lambdaB = BASE_GOALS * Math.exp(TEAM_COEF * (atkB - a.def) - SKILL_COEF * skill);
  return { lambdaA, lambdaB };
}

export function soccerProbabilities(lambdaA: number, lambdaB: number, max = 12) {
  const a = poissonVector(lambdaA, max);
  const b = poissonVector(lambdaB, max);
  const { aWins, tie, bWins } = compare(a, b);
  const total = convolve(a, b);
  // Both teams to score
  const btts = (1 - a[0]) * (1 - b[0]);
  // A wins by 2+
  let aBy2 = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (i - j >= 2) aBy2 += a[i] * b[j];
  return { aWins, draw: tie, bWins, total, btts, aBy2, a, b };
}

export function videoGameOdds(input: VideoGameInput, vig = 0, research?: Research | null): OddsResult {
  const teamA = resolveTeam(input.teamA, research?.teamA);
  const teamB = resolveTeam(input.teamB, research?.teamB);
  let skill = input.skill ?? 0;
  const why: string[] = [];

  if (input.h2hGames && input.h2hGames > 0) {
    const p = bayesianWinProb(input.h2hWins ?? 0, input.h2hGames);
    const weight = input.h2hGames / (input.h2hGames + 5);
    const extra = Math.max(-4, Math.min(4, Math.log(p / (1 - p)) * 2.5)) * weight;
    skill += extra;
    why.push(
      `${input.playerA} is ${input.h2hWins}-${input.h2hGames - (input.h2hWins ?? 0)} in the last ${input.h2hGames} vs ${input.playerB} → treated as ${extra >= 0 ? "+" : ""}${extra.toFixed(1)} skill notches.`,
    );
  }

  const { lambdaA, lambdaB } = expectedGoals(teamA, teamB, skill);
  const s = soccerProbabilities(lambdaA, lambdaB);
  const aLabel = `${input.playerA} (${teamA.short})`;
  const bLabel = `${input.playerB} (${teamB.short})`;

  why.unshift(
    `${teamA.name} rated ${teamA.ovr} (ATT ${teamA.att} / DEF ${teamA.def}) vs ${teamB.name} ${teamB.ovr} (ATT ${teamB.att} / DEF ${teamB.def})${research?.teamA ? " — ratings from live research" : " — seeded ratings"}.`,
  );
  if (input.skill)
    why.push(`Skill slider ${input.skill > 0 ? "+" : ""}${input.skill} toward ${input.skill > 0 ? input.playerA : input.playerB}.`);
  why.push(
    `Expected goals ${lambdaA.toFixed(2)} – ${lambdaB.toFixed(2)} → Poisson model: ${input.playerA} ${pct(s.aWins)}, draw ${pct(s.draw)}, ${input.playerB} ${pct(s.bWins)}.`,
  );

  const markets: Market[] = [
    buildMarket(
      "ml",
      "moneyline",
      "Match result (90 min)",
      [
        { key: "a", label: aLabel, prob: s.aWins },
        { key: "draw", label: "Draw", prob: s.draw },
        { key: "b", label: bLabel, prob: s.bWins },
      ],
      vig,
    ),
  ];
  const main = fairHalfLine(s.total, 1.5);
  markets.push(totalMarket("total", `Total goals ${main}`, s.total, main, "goals", vig));
  const alt = main === 3.5 ? 2.5 : 3.5;
  markets.push(totalMarket("total_alt", `Total goals ${alt}`, s.total, alt, "goals", vig));
  markets.push(
    buildMarket(
      "btts",
      "prop",
      "Both teams score",
      [
        { key: "yes", label: "Yes", prob: s.btts },
        { key: "no", label: "No", prob: 1 - s.btts },
      ],
      vig,
    ),
  );
  markets.push(
    buildMarket(
      "a_by2",
      "prop",
      `${input.playerA} wins by 2+`,
      [
        { key: "yes", label: "Yes", prob: s.aBy2 },
        { key: "no", label: "No", prob: 1 - s.aBy2 },
      ],
      vig,
    ),
  );
  why.push(`Expected total ${(lambdaA + lambdaB).toFixed(1)} goals, so the main line sits at ${main}.`);
  if (research?.summary) why.push(research.summary);

  return { markets, why, source: research ? "research+math" : "math", research: research ?? null };
}

// ---------------- Shooting challenge (binomial) ----------------

export const DEFAULT_BASE_RATES: Record<string, number> = {
  threes: 0.33,
  "three pointers": 0.33,
  "free throws": 0.7,
  "mid-range": 0.4,
  layups: 0.65,
  "half court": 0.04,
  penalties: 0.75,
};

/** Pseudo-attempts of prior weight when shrinking a small sample toward the base rate. */
export const PRIOR_WEIGHT = 20;

export function baseRateFor(shotType: string): number {
  const k = shotType.trim().toLowerCase();
  return DEFAULT_BASE_RATES[k] ?? 0.4;
}

export function shrinkRate(made: number, attempts: number, base: number, weight = PRIOR_WEIGHT): number {
  return clampProb((made + base * weight) / (Math.max(0, attempts) + weight));
}

/**
 * Both shooters' pooled rate, used as the shrinkage center when both gave a sample. Shrinking
 * toward it regresses the gap between them (the moneyline) without dragging the combined
 * expectation away from what their own numbers imply (the total).
 */
export function pooledRate(input: Pick<ShootingInput, "aMade" | "aAttempts" | "bMade" | "bAttempts">): number | null {
  const att = Math.max(0, input.aAttempts) + Math.max(0, input.bAttempts);
  if (input.aAttempts <= 0 || input.bAttempts <= 0 || att <= 0) return null;
  return clampProb((input.aMade + input.bMade) / att);
}

export function shootingOdds(input: ShootingInput, vig = 0, research?: Research | null): OddsResult {
  const base = research?.baseRate ?? pooledRate(input) ?? baseRateFor(input.shotType);
  const pA = shrinkRate(input.aMade, input.aAttempts, base);
  const pB = shrinkRate(input.bMade, input.bAttempts, base);
  const n = Math.max(1, Math.round(input.shotsEach));
  const dA = binomialVector(n, pA);
  const dB = binomialVector(n, pB);
  const cmp = compare(dA, dB);
  const total = convolve(dA, dB);
  const noTie = cmp.aWins + cmp.bWins;

  const why = [
    `${input.playerA} shoots ${input.aMade}/${input.aAttempts}, ${input.playerB} ${input.bMade}/${input.bAttempts}. Blended with a ${pct(base)} base rate for ${input.shotType} (${PRIOR_WEIGHT} shot prior) → ${pct(pA)} vs ${pct(pB)}.`,
    `Binomial over ${n} shots each: ${input.playerA} out-shoots ${input.playerB} ${pct(cmp.aWins)}, tie ${pct(cmp.tie)} (ties push).`,
    `Expected combined makes ${mean(total).toFixed(1)} out of ${2 * n}.`,
  ];
  if (research?.summary) why.push(research.summary);

  const markets: Market[] = [
    buildMarket(
      "ml",
      "moneyline",
      `Most ${input.shotType} (ties push)`,
      [
        { key: "a", label: input.playerA, prob: noTie > 0 ? cmp.aWins / noTie : 0.5 },
        { key: "b", label: input.playerB, prob: noTie > 0 ? cmp.bWins / noTie : 0.5 },
      ],
      vig,
    ),
  ];
  const line = fairHalfLine(total);
  markets.push(totalMarket("total", `Combined makes ${line}`, total, line, "makes", vig));
  const lineA = fairHalfLine(dA);
  markets.push(totalMarket("a_total", `${input.playerA} makes ${lineA}`, dA, lineA, "makes", vig));
  const lineB = fairHalfLine(dB);
  markets.push(totalMarket("b_total", `${input.playerB} makes ${lineB}`, dB, lineB, "makes", vig));

  return { markets, why, source: research ? "research+math" : "math", research: research ?? null };
}

// ---------------- Head-to-head with record ----------------

export function h2hOdds(input: H2HInput, vig = 0): OddsResult {
  const { base, final } = h2hProbability({ wins: input.wins, games: input.games, skill: input.skill });
  const losses = Math.max(0, input.games - input.wins);
  const why = [
    input.games > 0
      ? `${input.playerA} is ${input.wins}-${losses} vs ${input.playerB}. Bayesian smoothing (Jeffreys prior) → ${pct(base)} per game, not a raw ${pct(input.wins / input.games)}.`
      : `No record yet, so we start at a coin flip.`,
  ];
  if (input.skill)
    why.push(
      `Skill adjustment ${input.skill > 0 ? "+" : ""}${input.skill} = ${input.skill * ELO_PER_SKILL_STEP} Elo points → ${pct(final)}.`,
    );

  const markets: Market[] = [];
  const bestOf = Math.max(1, input.bestOf | 0);
  if (bestOf > 1) {
    const series = seriesWinProb(final, bestOf);
    markets.push(
      buildMarket(
        "ml",
        "moneyline",
        `Wins best of ${bestOf}`,
        [
          { key: "a", label: input.playerA, prob: series },
          { key: "b", label: input.playerB, prob: 1 - series },
        ],
        vig,
      ),
    );
    markets.push(
      buildMarket(
        "g1",
        "moneyline",
        "Game 1 winner",
        [
          { key: "a", label: input.playerA, prob: final },
          { key: "b", label: input.playerB, prob: 1 - final },
        ],
        vig,
      ),
    );
    const dist = seriesGoesDistance(final, bestOf);
    markets.push(
      buildMarket(
        "distance",
        "prop",
        `Goes all ${bestOf} games`,
        [
          { key: "yes", label: "Yes", prob: dist },
          { key: "no", label: "No", prob: 1 - dist },
        ],
        vig,
      ),
    );
    why.push(`Best of ${bestOf} amplifies the edge: ${pct(final)} per game → ${pct(series)} to take the series.`);
  } else {
    markets.push(
      buildMarket(
        "ml",
        "moneyline",
        `${input.activity || "Match"} winner`,
        [
          { key: "a", label: input.playerA, prob: final },
          { key: "b", label: input.playerB, prob: 1 - final },
        ],
        vig,
      ),
    );
  }
  return { markets, why, source: "math", research: null };
}

// ---------------- Fully custom ----------------

export function customOdds(input: CustomInput, vig = 0, research?: Research | null): OddsResult {
  const gut = clampProb((input.gut ?? 50) / 100);
  let p = gut;
  const why: string[] = [];
  if (research?.probabilityA != null) {
    const r = clampProb(research.probabilityA);
    p = clampProb(0.7 * r + 0.3 * gut);
    why.push(`Research estimate ${pct(r)} for "${input.sideA}", blended 70/30 with your gut call of ${pct(gut)} → ${pct(p)}.`);
    if (research.summary) why.push(research.summary);
  } else {
    why.push(`Priced from your gut call: ${pct(gut)} for "${input.sideA}". Turn on AI research to have it look for reference data.`);
  }
  const markets = [
    buildMarket(
      "ml",
      "custom",
      input.question || "Who's right?",
      [
        { key: "a", label: input.sideA || "Yes", prob: p },
        { key: "b", label: input.sideB || "No", prob: 1 - p },
      ],
      vig,
    ),
  ];
  return { markets, why, source: research ? "research+math" : "math", research: research ?? null };
}
