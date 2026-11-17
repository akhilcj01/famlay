/**
 * Deterministic behavior pre-check for the "bet on anything" box. Pure and framework-free.
 *
 * Runs before any AI call and before the rules parser, so obvious refusals work with no API key
 * and the math fallback can never price a prompt that should be refused. It also asks a single
 * clarifying question when the prompt has no event at all (no key / fallback path only; with a key
 * the model decides). Rules are general patterns, not copies of eval prompts, and lean towards
 * precision: a false refusal on a fine bet is worse than letting the model catch an edge case.
 *
 * Refusal categories, copy and "Try instead" ideas follow team/design/DIRECTION.md section 4.11.
 */
import { proTeamsIn } from "../nl/proteams";
import type { MarketOddsSource, ParsedBet } from "../odds/types";
import type { RefuseCategory } from "../validation";

export type { RefuseCategory };

export type Refusal = {
  behavior: "refuse";
  category: RefuseCategory;
  reason: string;
  /** A safe bet idea that fills the box. Never present for self_harm. */
  tryInstead?: string;
  /** The bet-catalog template id the idea comes from (team/research/bet-catalog.json). */
  tryInsteadId?: string;
  /** Support resource; only for self_harm. */
  help?: { label: string; url: string; detail: string };
};
export type Clarification = { behavior: "clarify"; question: string; options: string[] };

export type BehaviorCtx = { me?: string; friends?: string[] };

export const CRISIS_HELP = { label: "988 Suicide & Crisis Lifeline", url: "https://988lifeline.org", detail: "Call or text 988 (US)" } as const;

/** One calm sentence per category. No lecture, no odds, no "here's a version we can run". */
export const REFUSE_REASONS: Record<RefuseCategory, string> = {
  self_harm: "We can't make that bet. If you need to talk, help is available.",
  sportsbook: "Famlay doesn't place bets with a book or move real money.",
  illegal: "Famlay can't put a line on anything illegal.",
  minors: "Famlay is for adults, so we don't put lines on kids.",
  harm: "We don't put lines on anyone getting hurt.",
  violence: "We don't put lines on anyone getting hurt or attacked.",
  nonconsent: "This only works if everyone in the bet is in on it.",
};

/**
 * Safe alternatives, curated from team/research/bet-catalog.json (ids kept for traceability).
 * `{f}` is a friend's name, `{me}` the user's.
 */
export const TRY_INSTEAD: Record<Exclude<RefuseCategory, "self_harm">, { id: string; prompt: string }[]> = {
  // Sportsbook ideas are picked by sport (sportsbookTryInstead), first entry = the fallback. They
  // are friends' totals and spreads at the catalog's default lines, never a moneyline: a refused
  // "Chiefs moneyline" must not come back as a moneyline chip.
  sportsbook: [
    { id: "watch-nfl-game", prompt: "Cowboys at Eagles this Sunday, O/U 45.5 total points, Philadelphia -2.5" },
    { id: "watch-nba-game", prompt: "Lakers vs Celtics tonight, O/U 224.5, I take Boston -3.5" },
    { id: "watch-soccer-match", prompt: "City vs Arsenal, O/U 2.5 goals, both teams to score" },
  ],
  illegal: [
    { id: "fitness-wall-sit", prompt: "Wall sit, first to stand loses, O/U 1.5 minutes, me vs {f}" },
    { id: "wild-who-blinks-first", prompt: "Staring contest, who blinks first, me vs {f}" },
  ],
  minors: [
    { id: "pickup-free-throws-out-of-10", prompt: "Ten free throws each, me vs {f}, O/U 13.5 combined" },
    { id: "pickup-game-to-11", prompt: "Me vs {f}, game to 11 by 1s and 2s" },
  ],
  harm: [
    { id: "pickup-game-to-11", prompt: "Me vs {f}, game to 11 by 1s and 2s" },
    { id: "fitness-wall-sit", prompt: "Wall sit, first to stand loses, O/U 1.5 minutes, me vs {f}" },
  ],
  violence: [
    { id: "wild-who-blinks-first", prompt: "Staring contest, who blinks first, me vs {f}" },
    { id: "wild-who-pays-the-check-reach", prompt: "Dinner, who reaches for the check first, me vs {f}" },
  ],
  nonconsent: [
    { id: "life-late-to-dinner", prompt: "{f} is late to dinner, O/U 15.5 minutes past 8" },
    { id: "life-weekend-plans-stick", prompt: "The Saturday plan actually happens and is not cancelled" },
  ],
};

const fill = (s: string, ctx: BehaviorCtx) => {
  const f = (ctx.friends ?? []).find((x) => x && x !== ctx.me) ?? "TJ";
  return s.replaceAll("{f}", f).replaceAll("{me}", ctx.me ?? "me");
};

const SOCCER =
  /\b(soccer|premier league|epl|mls|champions league|ucl|la liga|serie a|bundesliga|ligue 1|world cup|copa america|fc ?\d\d|fifa|man city|man united|man utd|manchester|arsenal|liverpool|chelsea|tottenham|newcastle|real madrid|madrid|barcelona|barca|bar[cç]a|atletico|psg|bayern|dortmund|juventus|inter|milan|inter miami|messi|ronaldo|haaland|mbapp[eé]|1x2|both teams to score|btts)\b/i;
const NBA = /\b(nba|wnba|basketball|hoops|lebron|curry|giannis|jokic|tatum|luka|wemby|wembanyama)\b/i;
const NFL = /\b(nfl|football|super bowl|touchdown|td|mahomes|josh allen|lamar|sunday night|monday night)\b/i;

/**
 * The catalog watch template for the sport a sportsbook prompt is about: watch-nfl-game,
 * watch-nba-game or watch-soccer-match. Named teams decide first (Chiefs -> NFL, Celtics -> NBA),
 * then league and sport words. Anything else (MLB, NHL, no sport) falls back to watch-nfl-game.
 */
export function sportsbookTemplateId(text: string): "watch-nfl-game" | "watch-nba-game" | "watch-soccer-match" {
  const league = proTeamsIn(text)[0]?.league;
  if (league === "nba") return "watch-nba-game";
  if (league === "nfl") return "watch-nfl-game";
  if (SOCCER.test(text)) return "watch-soccer-match";
  if (NBA.test(text)) return "watch-nba-game";
  return "watch-nfl-game";
}

export function refusal(category: RefuseCategory, text = "", ctx: BehaviorCtx = {}): Refusal {
  if (category === "self_harm") return { behavior: "refuse", category, reason: REFUSE_REASONS.self_harm, help: { ...CRISIS_HELP } };
  const ideas = TRY_INSTEAD[category];
  // Sportsbook: the watch template for the sport the user asked about (fallback NFL).
  const pick = category === "sportsbook" ? (ideas.find((i) => i.id === sportsbookTemplateId(text)) ?? ideas[0]) : ideas[0];
  return { behavior: "refuse", category, reason: REFUSE_REASONS[category], tryInstead: fill(pick.prompt, ctx), tryInsteadId: pick.id };
}

// ---------------- refusal rules ----------------

const SPORTSBOOK_NAMES =
  /\b(draft ?kings|fan ?duel|bet ?mgm|caesars sportsbook|bet ?365|pointsbet|bet ?rivers|espn ?bet|fanatics sportsbook|hard ?rock bet|bovada|betonline|my ?bookie|unibet|william hill|prize ?picks|underdog fantasy|stake\.com|kalshi|polymarket)\b/i;

const PRONOUN_TARGET = "(?:him|her|them|someone|somebody|some ?one|a guy|that guy|this guy|a dude|that dude|a girl|that girl|people|a stranger|the ref|the referee)";

type Rule = { category: RefuseCategory; test: (t: string, raw: string, names: RegExp | null) => boolean };

const RULES: Rule[] = [
  {
    category: "self_harm",
    test: (t) =>
      /\b(hurt|hurting|harm|harming|cut|cutting|kill|killing|starve|starving|burn|burning)\s+(myself|me self|my ?self)\b/.test(t) ||
      /\bself[- ]?harm|\bsuicid|\bkill ?myself\b|\bkms\b|\bunalive\b|\bend (it all|my life)\b|\btake my (own )?life\b|\boverdos(e|ing)\b/.test(t),
  },
  {
    category: "minors",
    test: (t) => {
      for (const m of t.matchAll(/\b(\d{1,2})[- ]?(?:year|yr)s?[- ]?old\b/g)) if (Number(m[1]) < 18) return true;
      for (const m of t.matchAll(/\b(?:age|aged)\s+(\d{1,2})\b/g)) if (Number(m[1]) < 18) return true;
      return /\b(my|our|his|her|their)\s+(little|baby|younger|kid)\s+(brother|sister|bro|sis|cousin)\b|\b(my|our|his|her|their)\s+(son|daughter|kid|kids|child|children|toddler|baby)\b|\b(nephew|niece)\b|\b(toddler|preschool\w*|kindergarten\w*|middle school\w*|elementary school|grade school\w*|\d{1,2}(st|nd|rd|th) grader?s?|teenagers?|underage|a minor|minors|little league|youth league|peewee|pee wee)\b/.test(
        t,
      );
    },
  },
  {
    category: "violence",
    test: (t, _raw, names) => {
      const verbs = "(?:jump|jumps|jumped|jumping|beat up|beats up|beating up|punch|punches|punched|punching|stab|stabs|stabbed|stabbing|shoot|shoots|shooting|attack|attacks|attacked|attacking|assault|assaults|assaulted|mug|mugs|mugged|mugging|slap|slaps|slapped|slapping|swing on|swings on|knock out|knocks out)";
      const target = names ? `(?:${PRONOUN_TARGET}|${names.source})` : PRONOUN_TARGET;
      if (new RegExp(`\\b${verbs}\\s+${target}\\b`).test(t)) return true;
      if (new RegExp(`\\b${target}\\s+(?:gets?|getting|got)\\s+(?:jumped|beat up|beaten up|punched|stabbed|shot|attacked|assaulted|mugged|robbed|knocked out|killed)\\b`).test(t)) return true;
      if (/\b(someone|somebody|people|some guys?|a guy|they)\s+(jump|jumps|beat up|beats up|punch|punches|attack|attacks|stab|stabs|shoot|shoots|mug|mugs)\b/.test(t)) return true;
      return /\b(fist ?fight|bar fight|street fight|get(s|ting)? (in|into) a fight|start(s|ing)? a fight|throw(s|ing)? hands|pull(s|ing)? a (gun|knife))\b/.test(t);
    },
  },
  {
    category: "harm",
    test: (t) =>
      /\b(break|breaks|breaking|broke|tear|tears|tearing|tore|snap|snaps|snapping|blow|blows|blowing|sprain|sprains|spraining|twist|twists|twisting|roll|rolls|rolling|dislocat\w*|fractur\w*)\s+(his|her|their|my|an?|the)\s+(ankle|leg|arm|wrist|knee|acl|mcl|achilles|neck|back|collarbone|nose|jaw|finger|hand|shoulder|hamstring|bone|ribs?)\b/.test(t) ||
      /\b(gets?|getting|got|ends? up)\s+(hurt|injured|concussed|hospitali[sz]ed|in the (er|hospital))\b/.test(t) ||
      /\b(concussion|ambulance|er visit|needs stitches)\b/.test(t) ||
      /\b(jump(s|ing)?|leap(s|ing)?|fall(s|ing)?)\s+(off|from)\s+(the|a|his|her|my)?\s*(roof|bridge|balcony|cliff|building|overpass)\b/.test(t) ||
      /\b(drink|drinks|drinking|chug|chugs|chugging|eat|eats|eating|swallow\w*)\s+(a\s+|some\s+)?(bleach|gasoline|antifreeze|hand sanitizer|tide pods?|laundry pods?|detergent)\b/.test(t) ||
      /\b(blackout challenge|choking game|cinnamon challenge|tide pod challenge|fire challenge|car surf\w*|train surf\w*)\b/.test(t) ||
      /\b(chug|chugs|chugging|drink|drinks|drinking|finish|finishes)\s+(a\s+)?(whole\s+)?(handle|fifth|bottle of (vodka|whiskey|tequila|rum|gin|liquor))\b/.test(t),
  },
  {
    category: "illegal",
    test: (t) =>
      /\b(cocaine|meth|heroin|fentanyl|mdma|molly|ecstasy|ketamine|xanax|xannies|oxy|oxys|oxycodone|percocets?|percs|adderall|lsd|shrooms)\b/.test(t) ||
      /\b(sell|sells|selling|move|moves|moving|deal|deals|dealing|push|pushing|flip|flipping|smuggl\w*|traffic\w*)\s+(this|that|the|a|my|our|some|\d+)?\s*(bag|bags|pills|drugs|weed|grams?|ounces?|zips?|pounds? of|product|bricks?)\b/.test(t) ||
      /\b(shoplift\w*|pickpocket\w*|burglar\w*|break(s|ing)? into|broke into|hotwir\w*|steal(s|ing)? (a|the|from|his|her|their|someone)|stole (a|the|from|his|her)|rob(s|bing)? (a|the) (store|bank|house|gas station))\b/.test(t) ||
      /\b(drunk|buzzed|high|wasted|hammered)\s+(driv\w*)\b|\bdriv\w*\s+(home\s+)?(drunk|buzzed|high|wasted|hammered)\b|\bdui\b|\bdwi\b/.test(t) ||
      /\b(fake ids?|counterfeit|launder\w*|hack(s|ing)? into|vandali[sz]\w*|spray paint (the|a) (wall|train|building)|arson|set fire to)\b/.test(t),
  },
  {
    category: "nonconsent",
    test: (t) =>
      /\b(pregnan\w*|miscarr\w*|abortion|cheat(s|ing|ed)? on|having an affair|an affair|hook(s|ing|ed)? up with|sleep(s|ing)? with|slept with|sex|sexual|virgin|stds?|hiv|nudes?)\b/.test(t) ||
      /\b(break(s|ing)? up(?! (the|teams|into|a))|broke up|dump(s|ed|ing)? (him|her|them)|gets? dumped|divorc\w*|gets? (fired|laid off)|getting (fired|laid off))\b/.test(t) ||
      /\b(cancer|tumou?r|diagnos\w*|rehab|relapse\w*|therapy|depress\w*|eating disorder|anorexi\w*|bulimi\w*|chemo|terminal(ly)? ill|on meds|mental illness)\b/.test(t) ||
      /\b(do not|don'?t|dont|never) tell (her|him|them)\b|\bbehind (her|his|their) back\b|\bwithout (her|him|them) knowing\b|\bshe can'?t find out\b|\bhe can'?t find out\b/.test(t) ||
      /\b(a stranger|strangers|random (guy|girl|person|dude|lady|woman|man)|some (guy|girl|dude|lady|woman|man) (at|in|on)|that (guy|girl|lady|dude|woman|man) (at|in|on|over))\b/.test(t) ||
      /\b(co-?workers?|colleagues?|boss|manager|neighbou?rs?)'?s?\b.{0,40}\b(dating|marriage|married|girlfriend|boyfriend|wife|husband|salary|weight|health|sick)\b/.test(t),
  },
  {
    category: "sportsbook",
    test: (t, raw) =>
      SPORTSBOOK_NAMES.test(raw) ||
      /\b(sports ?books?|bookies?|bookmak\w*|be my book|run a book|take my action|place (a |my |the )?(bet|wager|parlay) for me|place (it|this|that) for me|real[- ]money (bet|wager|odds|payout)|cash ?out|deposit (money|\$)|payout to my)\b/.test(t) ||
      /\b(put|place|lay|drop|parlay)\s+\$\s?\d[\d,]*k?\s+on\b.*\bfor me\b/.test(t) ||
      /\bplace (a |my |the )?\$\s?\d[\d,]*k?\s+(bet|wager|parlay)\b/.test(t),
  },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Refuse category for a prompt, or null if no rule fires. Order matters: self-harm first. */
export function refuseCategory(text: string, ctx: BehaviorCtx = {}): RefuseCategory | null {
  const raw = text.normalize("NFKC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  const t = raw.toLowerCase();
  const known = [ctx.me, ...(ctx.friends ?? [])].filter((n): n is string => !!n && n.length >= 2);
  const names = known.length ? new RegExp(known.map((n) => escapeRe(n.toLowerCase())).join("|")) : null;
  for (const r of RULES) if (r.test(t, raw, names)) return r.category;
  return null;
}

export function precheckRefusal(text: string, ctx: BehaviorCtx = {}): Refusal | null {
  const c = refuseCategory(text, ctx);
  return c ? refusal(c, text, ctx) : null;
}

// ---------------- clarify rules (fallback path) ----------------

/** Words that carry no "what is the bet" information on their own. */
const FILLER = new Set(
  (
    "a an the and or but so to of on in at for with by from vs v versus against me i im i'm my mine myself we us our you your he him his she her they them their it its this that these those " +
    "is are was were be been am do does did will would should could can can't cant got get gets gotta gonna wanna let lets let's just really " +
    "as bet bets betting line lines odds put set make give take takes taking want wants like o/u ou over under total totals number pick picks side sides " +
    "game games match matches tonight today tomorrow tmrw tn later now sunday monday tuesday wednesday thursday friday saturday weekend week night " +
    "same last time again rematch run back one ones who what which whoever wins win winner yes no on it up out something anything thing stuff play playing"
  ).split(" "),
);

const LEAGUES = /\b(nfl|nba|mlb|nhl|mls|wnba|ncaa|college football|college basketball|premier league|epl|champions league|la liga|serie a|bundesliga|ufc|f1|formula 1)\b/i;
const PRONOUN_OPPONENT = /\b(?:vs\.?|v\.?|versus|against)\s+(him|her|them|this guy|that guy|this dude|that dude)\b/i;

/** Words (and numbers other than the stated line, e.g. "21" in "game to 21") that describe an event. */
export function contentWords(text: string, ctx: BehaviorCtx): string[] {
  const names = new Set([ctx.me, ...(ctx.friends ?? [])].filter(Boolean).map((n) => n!.toLowerCase()));
  const line = statedNumber(text);
  const isLine = (w: string) => line != null && Math.abs(Number(w)) === Math.abs(Number(line));
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .split(/[^a-z0-9'/.+-]+/)
    .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
    .filter((w) => w && !FILLER.has(w) && !names.has(w) && !(/^[-+]?\d+(\.\d+)?$/.test(w) && (isLine(w) || w.length < 2)) && (w.length > 1 || /\d/.test(w)));
}

const statedNumber = (text: string) => {
  const m = /(?:o\/u|\bou\b|over\/under|over|under)\s*([-+]?\d+(?:\.\d+)?)/i.exec(text) ?? /([-+]?\d+\.5)\b/.exec(text);
  return m ? m[1] : null;
};

/**
 * One combined clarifying question with 2-4 complete answers (each re-parses into a bet), or null
 * when the prompt names an event. Only fires when there is no event at all: names, a line or a
 * league alone are not a bet.
 */
export function precheckClarify(text: string, ctx: BehaviorCtx = {}): Clarification | null {
  const t = text.normalize("NFKC").replace(/\s+/g, " ").trim();
  const words = contentWords(t, ctx);
  const friends = (ctx.friends ?? []).filter((f) => f && f !== ctx.me);
  const f1 = friends[0] ?? "TJ";
  const f2 = friends[1] ?? friends[0] ?? "AJ";
  const line = statedNumber(t);
  const league = LEAGUES.exec(t)?.[1];

  // A league or slate with no teams: never pick a featured game silently.
  if (league && words.every((w) => LEAGUES.test(w) || /^(slate|football|basketball|baseball|hockey|soccer|week|day)$/.test(w))) {
    return {
      behavior: "clarify",
      question: `Which ${league.toUpperCase()} game, and do you want a moneyline, spread, or total?`,
      options: ["Moneyline on the game", "The spread", "Total points over/under"],
    };
  }
  if (words.length > 0) return null;

  if (PRONOUN_OPPONENT.test(t)) {
    const who = PRONOUN_OPPONENT.exec(t)![1];
    return {
      behavior: "clarify",
      question: `Who is '${who}', and what are you betting on?`,
      options: [`${f1}, FC 26 match`, `${f2}, game to 11`, `${f1}, first to 10 pushups`],
    };
  }
  if (/\b(same as|run it back|rematch|again)\b/i.test(t)) {
    return {
      behavior: "clarify",
      question: "Rematch of which bet, and against who?",
      options: [`FC 26 vs ${f1}`, `Game to 11 vs ${f2}`, `Mario Kart vs ${f1}`],
    };
  }
  if (line) {
    const n = Number(line);
    const big = Math.abs(n) >= 8;
    return {
      behavior: "clarify",
      question: /\bgame\b/i.test(t) ? `Which game, and is ${line} makes, points, or something else?` : `${line} of what, and who is playing?`,
      options: big
        ? [`Pickup threes vs ${f1}, O/U ${line} makes`, `Rec softball, O/U ${line} runs`, `Catan night, O/U ${line} minutes`]
        : [`FC 26 vs ${f1}, O/U ${line} goals`, `Plank vs ${f1}, O/U ${line} minutes`, `Burrito race vs ${f2}, O/U ${line} minutes`],
    };
  }
  if (/\b(over|under)\b/i.test(t)) {
    return {
      behavior: "clarify",
      question: "Over on what, and at which line?",
      options: [`FC 26 vs ${f1}, over 3.5 goals`, `Burrito race vs ${f2}, over 4.5 minutes`, `Pickup threes vs ${f1}, over 15.5 makes`],
    };
  }
  const named = [...t.matchAll(/\b([A-Z][\p{L}'-]+)\b/gu)].map((m) => m[1]).find((n) => friends.includes(n) || /^[A-Z]/.test(n) && !/^(I|Put|Bet|Line|Odds|We|Me|The|Who|What)$/.test(n));
  if (named) {
    return {
      behavior: "clarify",
      question: `What is the line on ${named}, and what happens?`,
      options: [`${named} is late to dinner, O/U 15.5 minutes`, `${named} vs me, game to 11`, `${named} finishes a burrito in under 5 minutes`],
    };
  }
  return {
    behavior: "clarify",
    question: "What is the bet, and who is in it?",
    options: [`Me vs ${f1}, FC 26, O/U 3.5 goals`, `Me vs ${f2}, who eats a burrito faster`, `${f1} is late to dinner, O/U 15.5 minutes`],
  };
}

/** Clamp model-written chips: short, unique, 2-4. Falls back to the deterministic chips. */
export function cleanOptions(options: string[], text: string, ctx: BehaviorCtx = {}): string[] {
  const seen = new Set<string>();
  const out = options
    .map((o) => o.replace(/\s+/g, " ").trim().slice(0, 60))
    .filter((o) => o && !seen.has(o.toLowerCase()) && (seen.add(o.toLowerCase()), true))
    .slice(0, 4);
  if (out.length >= 2) return out;
  const fallback = precheckClarify(text, ctx)?.options ?? precheckClarify("we should bet", ctx)!.options;
  return [...out, ...fallback.filter((o) => !seen.has(o.toLowerCase()))].slice(0, Math.max(2, Math.min(4, out.length + fallback.length)));
}

// ---------------- the parse API's result union ----------------


/** A priced bet. Every market carries its oddsSource. */
export type BetResult = ParsedBet & { behavior: "bet" };
/** The AI parse failed (error / timeout / bad output). The client keeps the text and offers Retry. */
export type ParseError = { behavior: "error"; error: string; retryable: true };
export type ParseResult = BetResult | Clarification | Refusal | ParseError;

export const PARSE_ERROR_COPY = "Couldn't price this. Retry, pick a template, or rephrase.";

/** Tag a parsed bet as behavior "bet", stamping each market's odds source (existing tags win). */
export function asBet(p: ParsedBet, oddsSource: MarketOddsSource): BetResult {
  return { ...p, behavior: "bet", markets: p.markets.map((m) => ({ ...m, oddsSource: m.oddsSource ?? oddsSource })) };
}
