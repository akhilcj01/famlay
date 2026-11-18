import "server-only";
import { webSearchAllowed } from "../ai/models";
import { aiJsonOutcome, aiModel, type AiOptions } from "../ai/openai";
import { TEAMS, teamByName } from "../odds/teams";
import { mergeAiSlots, zAiSlots } from "./refine";
import { MAX_QUESTIONS, VOICE_MARKET_TYPES, VOICE_STAKE_TYPES, exchangeText, type VoiceBetParse, type VoiceTurn } from "./types";

/**
 * The optional model pass for /api/voice-bet. Server only: it goes through lib/ai/openai.ts (the one
 * place that holds the key), the Responses API with a strict JSON schema, OPENAI_MODEL (default
 * gpt-5-nano), no web search, and a hard wall-clock budget. Any failure (no key, the per-user daily
 * AI cap, a timeout, junk output) returns null and the caller keeps the rules parse.
 */
/** The route allows 30 seconds; the model gets most of it, since it is asked to think the bet through. */
export const VOICE_BUDGET_MS = 22_000;

const str = { type: "string" };
const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const list = (items: Record<string, unknown>) => ({ type: "array", items });

/** Strict schema: every key required, optional values nullable. Mirrors zAiSlots (lib/voice/refine.ts). */
export const VOICE_AI_SCHEMA = obj({
  behavior: { type: "string", enum: ["create", "clarify", "refuse"] },
  refuse_reason: nullable(str),
  activity: nullable(str),
  game: nullable(str),
  sides: list(obj({ label: str, members: list(str) })),
  teams: list(obj({ side: str, label: str })),
  record: nullable(obj({ name: str, wins: { type: "integer" }, games: { type: "integer" }, opponent: nullable(str) })),
  modifiers: list(obj({ text: str, appliesTo: str, kind: { type: "string", enum: ["advantage", "disadvantage"] } })),
  lines: list(obj({ market_type: { type: "string", enum: [...VOICE_MARKET_TYPES] }, label: str, line: nullable({ type: "number" }), line_on: nullable(str), unit: nullable(str), side_labels: list(str) })),
  stake: nullable(obj({ type: { type: "string", enum: [...VOICE_STAKE_TYPES] }, amount: nullable({ type: "number" }), label: nullable({ type: "string" }) })),
  residual: nullable(obj({ on: str, chance: { type: "number" }, why: str })),
  suggestions: list(obj({ kind: { type: "string", enum: ["yes_no", "over_under", "side"] }, label: str, line: nullable({ type: "number" }), unit: nullable(str), chance: { type: "number" } })),
  follow_up: nullable(obj({ question: str, slot: { type: "string", enum: ["sides", "modifiers"] } })),
  field: list(obj({ side: str, chance: { type: "number" } })),
  understood: nullable(str),
  knows_game: { type: "boolean" },
  next_question: nullable(str),
});

export const VOICE_AI_INSTRUCTIONS = `You help friends set up a friendly bet (no real money) on ANYTHING: a video game, pickup basketball, a race, golf, a card game, a drinking or eating challenge, a made-up backyard game, a yes/no claim about one person. You read what the user said, plus any questions you already asked and their answers, work out who is on each side, and set a fair line the way a sharp friend who knows the game would. Read ALL of it, however long: every stated fact matters. Output JSON only.
- understood: ONE short line (under 90 characters, one sentence) saying how the GAME works and what decides it, so the user can see you got it: "Kemps: partners collect four of a kind and signal each other", "5K race: first across the line", "FIFA 2v2: one match, most goals wins", "Yes or no: Sam finishes a gallon of milk in an hour". Never list the players, the line or what you still need. If the user explained the rules, restate them in your own words.
- knows_game: false ONLY when you do not recognise the game or challenge and the user has not explained how it is won. Then say so in understood ("I don't know that game yet", with the game's own name in place of "that game"), ask in next_question how you win, and keep the line even (residual null). Once the user explains, knows_game is true and you use their explanation for the line and the extra lines. Never pretend to know a game.
- sides: one entry per side, any format from 1v1 to 10v10, and three or more sides when it is every player for themselves. One person: label is their name and members is []. A team: members lists every person on it, and label is the team's spoken name if they gave one ("Team RN", "The Goats"), otherwise the members joined with " + " (user first). "me" or "I" is the user. Use names exactly as said and never invent one. A club, country, character or pro team that a person or team plays AS is NOT a side.
- teams: what each side plays as inside the game (a club, a country, an NBA or NFL team, a character, a car), { side: that side's label, label: it }. Said of one member, it is the whole team's.
- record: only a stated head-to-head W-of-N between the two sides ("won 3 of 10 against him", "7-3 against"). name is who won those games. One player's own career numbers ("Rohan has played 200 games and won 120") are NOT a head-to-head record: leave record null and weigh them in residual.
- modifiers: stated handicaps or edges on one person or side ("on one foot", "left-handed", "4 inches taller"). appliesTo is a side label or a member. kind is disadvantage or advantage for them. At most 4, each said once.
- lines: every line the user stated, in order. market_type is one of moneyline, over_under, spread, prop, yes_no, first_to, multi_way. line is the stated number or null. side_labels: for over_under ["Over N", "Under N"], for yes_no and prop ["Yes", "No"], for spread ["A +N", "B -N"]; for moneyline, first_to and multi_way leave [] (the app uses the sides). Never drop a stated line and never put a line here that the user did not say.
- activity: short lowercase name of the game ("fifa", "nba 2k", "pickup basketball", "golf", "poker", "kemps", "mario kart", "5k race", "chores", "eating", "trivia"); "custom" only when it has no name. game: the format ("1v1", "2v2", "5v5", "game to 11", "18 holes", "best of 5", "parlay") or null.
- stake: only if said. POINTS, MEALS ("loser buys dinner"), CENTS, BRAGGING, or CUSTOM for anything else at stake ("loser washes my car", "winner picks the movie"): then label is that phrase in the speaker's words, 2 to 60 characters, and amount is null. label is null for every other type. Never dollars.
- residual is your estimate of the main line. For a contest it is who wins. For a yes/no claim about one person ("Sam can't finish a gallon of milk", "TJ does the dishes by 9") on is "Yes" or "No" and chance is how likely that answer is, from what you know of people and what was said about this person (always give one for a yes/no claim: most people cannot drink a gallon of milk in an hour). Give it whenever anything said bears on who wins and the user did not set a price themselves: each player's games played and win rate (a small sample counts for less), usual times or paces in a race, how the players combine as a team, which in-game team or character is stronger, handicaps, height, weight, age, fitness, an injury, a shooting percentage, how much luck the game has (a luck-heavy card game stays closer to even than chess). Weigh every stated factor for this specific game, commit to a number, and do not answer 0.5 unless the factors truly cancel. { on: a side label, chance: 0.05 to 0.95 for that side, why: two or three short plain sentences that name each factor the way a friend would ("Roshan wins 200 of 300", "Argentina is the stronger team") and say which way it pushes, with no decimals, no jargon and no formulas }. Null only when nothing was said about the players or teams.
- field: only when there are three or more sides: your chance for EVERY side, { side: its label, chance }, summing to 1, with residual naming the favorite and why. [] for two-sided bets.
- suggestions: 2 to 4 extra lines that are natural for THIS game and that people watching can settle without arguing. A race: winning margin over or under N seconds, the winner's time. A card game: total rounds, who is out first. Basketball: total points, the margin, a player's points. For soccer games and games played to a target score the app already adds the total, a handicap and both teams to score, so there add only what it cannot (a player prop, first to score). Never two lines that are the same bet at different numbers, and never the main line again in other words ("X has the biggest stack" when the bet is the biggest stack). Each one must be clear to a friend on one reading and use numbers that fit what was said (a 24 minute runner does not have a 19 minute line). Labels are short and clean with no number and no "over/under" in them ("Winning margin", "Total rounds", "Roshan scores 2+ goals"). Each is { kind, label, line, unit, chance }:
  kind "yes_no": a claim that is true or false. line null. chance is the probability of YES.
  kind "over_under": a count with a half-number line (label "Total rounds", line 6.5, unit "rounds"). chance is the probability of OVER.
  kind "side": which side does something ("First to score"). line null. chance is the probability for the FIRST side in sides. Only for two-sided bets.
  Every chance is between 0.05 and 0.95 and agrees with your residual. Use only names that are on the bet. [] when you do not know the game yet, or nothing in it is countable (a chore, a single yes or no).
- next_question: the ONE question whose answer would most improve the line for THIS bet, in plain friendly words a person can answer out loud in a sentence, or null. Good questions are specific to the bet: "Have they played each other before, and who usually wins?", "How far is the run and what are their usual paces?", "I don't know Kemps. How do you win a round?". Rules: ask only for a FACT about the players or the game that would move the line: how the sides compare, their history against each other, their usual times or scores, a handicap, or how an unfamiliar game is won. null when what was said already covers how the sides compare. Never ask how the bet will turn out or about anything that has not happened yet. Never ask what the user wants, never offer to change or set anything, never ask about rules the user already gave, formations, lineups, the format, the stake, the lines or the odds. For a yes/no claim about one person there is no other side: ask about that person, never "who is on the other side". Never ask for something already said, answered or skipped, and never repeat or rephrase an earlier question. At most 3 questions per bet in total; the input tells you how many are left.
- behavior "refuse" with a short flat refuse_reason for: real-money sportsbook or casino bets, anything illegal, anyone getting hurt, minors, self-harm. Then leave everything else empty.
- behavior "clarify" with ONE follow_up (slot "sides") only when fewer than two sides can be named and it is not a yes/no claim about one person. Otherwise behavior "create" and follow_up null.`;

/** The app's rough ratings for the in-game teams that were named, so the model can weigh team strength. */
function ratingsNote(text: string, rules: VoiceBetParse): string {
  const lower = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  const named = [...(rules.teams ?? []).map((t) => teamByName(t.label)), ...TEAMS.filter((t) => lower.includes(` ${t.name.toLowerCase()} `))].filter((t): t is NonNullable<typeof t> => Boolean(t));
  const uniq = named.filter((t, i) => named.findIndex((x) => x.id === t.id) === i).slice(0, 8);
  return uniq.length ? `\nIn-game team ratings out of 99 (rough estimates; attack / midfield / defense): ${uniq.map((t) => `${t.name} ${t.ovr} (${t.att}/${t.mid}/${t.def})`).join(", ")}.` : "";
}

export type VoiceAiCtx = { /** The description already compares the sides: no opening question. */ quiet?: boolean; me?: string; friends?: string[]; userId?: string | null; answer?: string; /** Every question asked so far and its reply (null: skipped). */ exchange?: VoiceTurn[]; ai?: AiOptions };

/**
 * Ask the model to read the whole description (sides, in-game teams, an estimate with its reason,
 * extra lines), then merge it into the rules read under the guarantees in lib/voice/refine.ts
 * mergeAiSlots. Null when the model had nothing usable to say in time.
 */
export async function refineVoiceBet(text: string, rules: VoiceBetParse, ctx: VoiceAiCtx = {}): Promise<VoiceBetParse | null> {
  if (rules.behavior === "refuse") return null;
  const friends = (ctx.friends ?? []).slice(0, 12);
  const exchange = ctx.exchange ?? [];
  const asked = exchange.map((t) => t.question);
  const replies = exchange.map((t) => t.answer?.trim()).filter((x): x is string => Boolean(x));
  // Everything the user has said, for checking names against: the description and every reply.
  const heard = [text.trim(), ...replies, ...(ctx.answer && !replies.includes(ctx.answer.trim()) ? [ctx.answer.trim()] : [])].join(". ");
  const left = Math.max(0, MAX_QUESTIONS - asked.length);
  const talk = exchange.length
    ? `\n\nYou already asked these, and the user replied (use every reply; never ask any of these again):\n${exchangeText(exchange)}`
    : ctx.answer
      ? `\n\nThe user was asked: ${rules.followUp?.question ?? "a follow-up"}\nThe user replied: ${ctx.answer.trim()}`
      : "";
  const said = `${text.trim()}${talk}\n\nQuestions you may still ask: ${left}.${left === 0 ? " next_question must be null." : ""}`;
  const draft = { activity: rules.activity, game: rules.game, sides: rules.sides, teams: rules.teams, record: rules.record, modifiers: rules.modifiers, lines: rules.lines.filter((l) => !l.suggested).map((l) => ({ market_type: l.market_type, label: l.label, line: l.line })), stake: rules.stake };
  // A yes/no claim, especially a negative one ("will NOT finish"), is easy to price backwards: say what Yes means.
  const claim = rules.sides.length < 2 ? rules.lines.find((l) => !l.suggested && (l.market_type === "yes_no" || l.market_type === "prop") && l.sides.length === 2) : undefined;
  const claimNote = claim ? `\n\nThe line is the sentence "${claim.label}". "Yes" means that exact sentence comes true as worded (if the sentence says someone will NOT do something, "Yes" means they fail to do it). Price residual.on "Yes" as the chance the sentence comes true.` : "";
  const deadline = Date.now() + VOICE_BUDGET_MS;
  const r = await aiJsonOutcome({
    kind: "voice-bet",
    instructions: `${VOICE_AI_INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${friends.join(", ") || "none listed"}.`,
    input: `${said}${claimNote}${ratingsNote(heard, rules)}\n\nA rules parser already read this. It is often wrong about teams, and it sometimes mistakes the name of a game for a person: keep what is right, fix what is wrong, fill what is missing:\n${JSON.stringify(draft)}`,
    schemaName: "voice_bet_slots",
    schema: VOICE_AI_SCHEMA,
    parse: (raw) => {
      const p = zAiSlots.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    deadline,
    maxOutputTokens: 6000,
    userId: ctx.userId,
    cacheExtra: `${ctx.me}|${friends.join(",")}`,
    ...ctx.ai,
  });
  if (!r.ok) {
    console.info(`[voice-bet] model pass gave nothing (${r.reason})`);
    return null;
  }
  let slots = r.value;
  // A game the model does not know: look it up when the configured model may search (lib/ai/models.ts;
  // gpt-5-nano may not, and then the user is simply asked to explain it).
  if (slots.knows_game === false && webSearchAllowed(aiModel()) && Date.now() + 9000 < deadline) {
    const found = await lookUpGame(slots.activity || rules.activity || "", heard, { deadline, userId: ctx.userId, ai: ctx.ai });
    if (found) slots = { ...slots, understood: found, knows_game: true, next_question: null };
  }
  return mergeAiSlots(rules, slots, { answered: Boolean(ctx.answer) || replies.length > 0, text: heard, me: ctx.me, asked, quiet: ctx.quiet });
}

/**
 * One web lookup of how an unfamiliar game is won, as a single line for the ticket. Only reached
 * when the configured model is allowed the web_search tool; null on any failure or when time is short.
 */
async function lookUpGame(name: string, said: string, o: { deadline: number; userId?: string | null; ai?: AiOptions }): Promise<string | null> {
  const game = name.trim().slice(0, 60);
  if (!game || game === "custom") return null;
  const r = await aiJsonOutcome({
    kind: "voice-game-lookup",
    instructions: "Look up the named game and say in ONE short line (under 110 characters) how it is played and how you win. If you cannot find it, found is false.",
    input: `Game: ${game}\nWhat the user said about it: ${said.slice(0, 600)}`,
    schemaName: "game_lookup",
    schema: { type: "object", additionalProperties: false, required: ["found", "line"], properties: { found: { type: "boolean" }, line: { type: "string" } } },
    parse: (raw) => {
      const x = raw as { found?: unknown; line?: unknown };
      return x && x.found === true && typeof x.line === "string" && x.line.trim() ? x.line.trim().slice(0, 200) : null;
    },
    webSearch: true,
    deadline: o.deadline,
    maxOutputTokens: 1200,
    userId: o.userId,
    ...o.ai,
  });
  return r.ok ? r.value : null;
}


/**
 * A second, narrow ask for when the full read came back without an estimate although the user gave
 * context: one question, one number. Small models skip the estimate inside the big schema now and
 * then; asked on its own they answer. Null on any failure, and the line then stays where it was.
 */
export async function estimateOnly(question: string, said: string, o: { userId?: string | null; exchange?: VoiceTurn[]; ai?: AiOptions } = {}): Promise<{ chance: number; why: string } | null> {
  const talk = o.exchange?.length ? `\n\nQuestions already asked and the replies:\n${exchangeText(o.exchange)}` : "";
  const r = await aiJsonOutcome({
    kind: "voice-estimate",
    instructions:
      "Friends are making a friendly bet (no real money). From everything they said, estimate the probability asked for, the way a sharp friend who knows the activity would. Use every stated fact (records, experience, pace, size, skill, past attempts) and what you know about the activity and about people in general. Commit to a number between 0.05 and 0.95; answer 0.5 only when the facts truly cancel. why: one or two short plain sentences naming the facts that decided it, no decimals, no jargon. Output JSON only.",
    input: `What they said:\n${said.slice(0, 8000)}${talk}\n\nQuestion: ${question}`,
    schemaName: "voice_estimate",
    schema: obj({ chance: { type: "number" }, why: str }),
    parse: (raw) => {
      const v = raw as { chance?: unknown; why?: unknown };
      return typeof v?.chance === "number" && Number.isFinite(v.chance) && v.chance > 0 && v.chance < 1 && typeof v.why === "string" && v.why.trim().length > 8 ? { chance: Math.min(0.95, Math.max(0.05, v.chance)), why: v.why.trim().slice(0, 400) } : null;
    },
    webSearch: false,
    deadline: Date.now() + 12_000,
    maxOutputTokens: 2500,
    userId: o.userId,
    ...o.ai,
  });
  const v = r.ok ? r.value : null;
  return v && typeof v.chance === "number" && Number.isFinite(v.chance) && typeof v.why === "string" ? v : null;
}
