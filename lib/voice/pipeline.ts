import "server-only";
import type { AiOptions } from "../ai/openai";
import { estimateOnly, refineVoiceBet } from "./ai";
import { applyContextEstimate, contextChance } from "./context";
import { parseVoiceBet } from "./fallback";
import { bookGame, bookGamesFor, gameWithBooks, kalshiGamesFor } from "../books/feed";
import { consensus } from "../books/odds";
import { fetchGame, gamesFor } from "../sports/feed";
import { teamNamesSaid } from "../sports/game";
import { findRealGame, ticketForGame, type LinkInput } from "./live-game";
import { round6 } from "./odds";
import { blendWithHeuristic, shouldRefine } from "./refine";
import { withSuggestions } from "./suggest";
import type { VoiceBetParse, VoiceTurn } from "./types";

export type VoicePipelineInput = {
  text: string;
  /** The reply being answered now (also the last answered entry of `exchange`). */
  answer?: string;
  /** The parse on screen, possibly edited. */
  prior?: VoiceBetParse;
  /** Every question asked so far and its reply (null: skipped), oldest first. */
  exchange?: VoiceTurn[];
  me: string;
  friends: string[];
  userId?: string | null;
  /** May the model be asked (a key is set, the caller is under its caps, the client did not opt out)? */
  model: boolean;
  ai?: AiOptions;
  /** The user said the bet is not on the real game it was matched to. */
  noGame?: boolean;
};

/**
 * Everything POST /api/voice-bet does after its gates, in one place so it can be exercised without
 * a request: the rules read, the instant estimate, the model's read of the whole conversation
 * (when allowed and worth it), the blend of the two estimates, and the suggested lines.
 *
 * The rules parser reads the description and the replies, never the questions. With the model off
 * or failing, the result is the rules read with its own single follow-up, as before.
 */
export async function voiceBetPipeline(i: VoicePipelineInput): Promise<VoiceBetParse> {
  const { text, prior, me, friends } = i;
  const exchange = i.exchange ?? [];
  const replies = exchange.map((t) => t.answer?.trim()).filter((x): x is string => Boolean(x));
  const answer = i.answer?.trim() || replies[replies.length - 1] || undefined;
  // Everything the user has said so far: the description plus every reply.
  const said = [text, ...replies, ...(answer && !replies.includes(answer) ? [answer] : [])].join(". ");
  // `rules` is the plain read the model refines; `estimated` adds the instant context estimate
  // (records, experience, paces, height, weight, age) the client already showed while the user talked.
  const rules = parseVoiceBet(text, { me, friends, answer, prior, plain: true });
  // A bet on a real game this week: the ticket comes from the game itself (the posted line, or the
  // live score when it is being played), and no model is asked. Replies re-read the same way.
  // Pro teams named but no game of theirs coming up (it was last night, or it is weeks away): said
  // plainly, rather than quietly turned into an even bet between the people named.
  let noFixture: string | null = null;
  if (!i.noGame && rules.behavior !== "refuse") {
    const linked = await realGameTicket({ text: said, rules, me, friends }).catch(() => null);
    if (linked) return linked;
    const teams = teamNamesSaid(said);
    if (teams.length && exchange.length === 0) noFixture = `I can't find a ${teams.slice(0, 2).map(cap).join("–")} game still to be played in the next few days, so there is no real line to use. Is this about a different game, or a bet on something else?`;
  }
  const estimated = applyContextEstimate(said, rules, { me });
  let out = estimated;
  if (i.model && rules.behavior !== "refuse" && (exchange.length > 0 || shouldRefine(rules, said) || estimated !== rules)) {
    try {
      // A long description that already gave the heuristic something to count for the sides needs no opening question.
      const refined = await refineVoiceBet(text, rules, { me, friends, userId: i.userId, answer, exchange, quiet: exchange.length === 0 && quiet(rules, estimated, said), ai: i.ai });
      // Both reads exist: the line is their midpoint, which damps the small model's run-to-run swing.
      // Only the model has one: it stands. Only the heuristic: it fills in rather than leave it even.
      if (refined) out = refined.chanceSource === "ai" ? blendWithHeuristic(refined, contextChance(said, refined, { me })) : applyContextEstimate(said, refined, { me });
    } catch {
      // Any model failure at all: the rules parse stands. Nothing about the failure reaches the client.
      console.warn("[voice-bet] model pass failed; using the rules parse");
      out = estimated;
    }
  }
  // The model read the bet but priced nothing, and the user did say things that bear on it: ask for
  // the number alone. Only for a two-sided main line (a contest or a yes/no claim) that is still even.
  // A claim worded in the negative ("Rishi will not finish 20 wings") is priced backwards by small
  // models more often than not, so it is always asked in the positive and flipped here.
  const mainIdx = out.lines.findIndex((l) => !l.suggested && l.sides.length === 2);
  const positive = out.sides.length < 2 && mainIdx >= 0 && /^yes$/i.test(out.lines[mainIdx].sides[0].label) ? positiveForm(out.lines[mainIdx].label) : null;
  const unpriced = out.chanceSource === "even" && !out.record && (replies.length > 0 || said.trim().split(/\s+/).length >= 14);
  if (i.model && out.behavior !== "refuse" && out.chanceSource !== "user_set" && (unpriced || (positive && out.chanceSource !== "laplace" && out.chanceSource !== "laplace+modifier"))) {
    const li = mainIdx;
    const main = out.lines[li];
    if (main) {
      const claim = out.sides.length < 2;
      const question = positive
        ? `How likely is it that this happens: "${positive}"?`
        : claim
          ? `How likely is it that this exact sentence comes true as worded: "${main.label}"?`
          : `How likely is it that ${main.sides[0].label} beats ${main.sides[1].label}?`;
      const ask = () => estimateOnly(question, text, { userId: i.userId, exchange, ai: i.ai }).catch(() => null);
      // A negative claim must not be left on the full read's number (often backwards): one retry.
      const got = (await ask()) ?? (positive ? await ask() : null);
      const est = got && positive ? { ...got, chance: 1 - got.chance } : got;
      if (est && Math.abs(est.chance - 0.5) >= 0.02) {
        const p = round6(Math.round(est.chance * 100) / 100);
        const lines = out.lines.map((l, k) => (k === li ? { ...l, sides: [{ ...l.sides[0], chance: p }, { ...l.sides[1], chance: round6(1 - p) }] } : l));
        const why = est.why.replace(/[.\s]+$/, "");
        out = { ...out, lines, chance: p, chanceOn: main.sides[0].label, chanceSource: "ai", reasoning: `${why}. That puts ${main.sides[0].label} at ${Math.round(p * 100)}% and ${main.sides[1].label} at ${Math.round((1 - p) * 100)}%. Drag the line if you know better.`.slice(0, 1200) };
      }
    }
  }
  if (i.model && exchange.length === 0 && out.behavior === "create") {
    // A game neither the rules nor (by its own summary) the model can describe, with no explanation
    // given: ask how it works before anything else. The reply is then used for the line and the extras.
    const name = unfamiliarGame(text, rules, out);
    if (name != null && out.followUp?.slot !== "sides") {
      out = { ...out, followUp: { question: name ? `I don't know ${name}. How does it work, and how do you win?` : "What are you playing, and how do you win?", slot: "context" }, ...(name ? { understanding: `I don't know ${name} yet` } : {}) };
    }
    // Otherwise, a bare matchup the model had nothing to ask about still opens the conversation.
    else if (!quiet(rules, estimated, said)) out = withOpeningQuestion(out);
  }
  // The user just explained a game the app did not know: if the model's summary still says nothing
  // about how it is played, show the user's own first sentence so the ticket reflects what was taught.
  const taught = exchange.find((t) => t.answer?.trim() && /^(?:I don't know\b|What are you playing)/.test(t.question));
  if (taught && out.behavior === "create" && unfamiliarGame("", { ...rules, activity: null }, out) != null) {
    const name = /^I don't know (.+?)\. /.exec(taught.question)?.[1] ?? "";
    const first = taught.answer!.trim().split(/(?<=[.!?])\s+/).slice(0, 1).join(" ").replace(/[.!?\s]+$/, "");
    const line = `${name ? `${name}: ` : ""}${first.replace(/^(?:it's|it is|its)\s+/i, "")}`;
    out = { ...out, understanding: line.length > 120 ? line.slice(0, 121).replace(/\s+\S*$/, "") : line, ...(name && (!out.activity || out.activity === "custom") ? { activity: name.toLowerCase().slice(0, 60) } : {}) };
  }
  if (noFixture && out.behavior === "create" && !out.event) out = { ...out, followUp: { question: noFixture.slice(0, 240), slot: "context" } };
  // More to bet on than who wins: total goals, a handicap and so on, priced from the main line.
  out = withSuggestions(out, { rebuild: true });
  if (!out.understanding && prior?.understanding && out.behavior !== "refuse") out = { ...out, understanding: prior.understanding };
  return out;
}

const cap = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** The ticket for a real game the words are about, or null. The schedule is cached; a slow feed gives null. */
async function realGameTicket(i: LinkInput): Promise<VoiceBetParse | null> {
  const match = findRealGame(i, await gamesFor(i.text));
  if (!match) return bookOnlyTicket(i);
  const now = (await fetchGame(match.game.league, match.game.id)) ?? match.game;
  if (now.state === "post") return null;
  // Sportsbook prices, when a provider key is set: the consensus replaces the scores feed's one line.
  const { game, event } = await gameWithBooks(now);
  const ticket = ticketForGame(i, match, game);
  const books = event && game !== now ? Math.max(consensus(event).books, event.exchange ? 1 : 0) : 0;
  if (!ticket?.event || !books) return ticket;
  const from = books === 1 ? "From the Kalshi exchange" : `Across ${books} sportsbooks`;
  return { ...ticket, event: { ...ticket.event, books }, reasoning: (ticket.reasoning ?? "").replace(/^From the posted line/, `${from}, margin taken out`).replace(/^Live right now/, `${from}, live right now`) };
}

/** A sport with no scores feed (tennis, a fight, cricket): found on the sportsbooks' schedules and priced from them. */
async function bookOnlyTicket(i: LinkInput): Promise<VoiceBetParse | null> {
  const match = findRealGame(i, await bookGamesFor(i.text));
  if (!match) return kalshiOnlyTicket(i);
  const hit = await bookGame(match.game.league, match.game.id);
  // Listed but not priced by at least two books: the exchange may still have it.
  if (!hit || hit.game.preHomeWin == null) return kalshiOnlyTicket(i);
  const ticket = ticketForGame(i, { ...match, game: hit.game }, hit.game);
  return ticket?.event ? { ...ticket, event: { ...ticket.event, books: consensus(hit.event).books } } : ticket;
}

/**
 * Last look: the Kalshi exchange, which lists sports nothing else here does (esports, darts, table
 * tennis, small leagues) and needs no key. Priced from its buy and sell prices; the line follows them.
 */
async function kalshiOnlyTicket(i: LinkInput): Promise<VoiceBetParse | null> {
  const match = findRealGame(i, await kalshiGamesFor(i.text));
  if (!match || match.game.preHomeWin == null) return null;
  const ticket = ticketForGame(i, match, match.game);
  if (!ticket?.event) return ticket;
  return { ...ticket, event: { ...ticket.event, books: 1 }, reasoning: (ticket.reasoning ?? "").replace(/^Across the sportsbooks/, "From the Kalshi exchange").replace("follows the books' prices", "follows Kalshi's prices, and settles from its result") };
}

/** A long description that already gave the math or the heuristic something to count needs no opening question. */
function quiet(rules: VoiceBetParse, estimated: VoiceBetParse, said: string): boolean {
  return (Boolean(rules.record) || estimated !== rules) && said.trim().split(/\s+/).length >= 35;
}

/**
 * The opening question for a bet that is still even with nothing asked: who usually wins. Works for
 * any contest, for a field of three or more, and for a yes/no claim about one person. It is a
 * "context" question, so the bet can be sent without answering it.
 */
export function withOpeningQuestion(p: VoiceBetParse): VoiceBetParse {
  if (p.behavior !== "create" || p.followUp || p.chanceSource !== "even" || p.game === "parlay" || p.record) return p;
  const main = p.lines.find((l) => !l.suggested && l.sides.length >= 2);
  if (!main) return p;
  let question: string;
  if (p.sides.length === 2) question = `Have ${p.sides[0].label} and ${p.sides[1].label} gone head to head at this before, and who usually wins?`;
  else if (p.sides.length >= 3) question = "Who usually comes out on top when this group plays, and who is usually last?";
  else if (p.sides.length === 1 && main.market_type === "yes_no") question = `How often does ${p.sides[0].label} actually pull off something like this?`;
  else return p;
  return { ...p, followUp: { question: question.slice(0, 240), slot: "context" } };
}

/**
 * Is this a game nobody has described yet? The rules list does not have it, the user gave no hint
 * of how it is won, and the model's one-line summary is not of the form "Name: how it works".
 * Returns the game's name as said ("" when it has none), or null when the game is understood.
 */
export function unfamiliarGame(text: string, rules: VoiceBetParse, out: VoiceBetParse): string | null {
  if ((rules.activity && rules.activity !== "custom") || rules.sides.length < 2 || rules.game === "parlay") return null;
  // The user already explained it, or it is plainly a contest of who does more or gets there first.
  if (/\b(?:you win|to win|wins? (?:by|when|if)|whoever|who can|who (?:finishes|gets|eats|drinks|makes|scores|runs|lasts)|the goal|you have to|most (?:makes|points|wins)|first (?:to|team|one|person)|loses|rac(?:e|ing)|faster|longer|farther|more)\b/i.test(text)) return null;
  // "Zonkadoodle: best of three, first to two wins" names a format, not a game: it has to say what players do.
  const line = /^([\p{L}\p{N}][\p{L}\p{N}' -]{1,23}):\s*(.+)$/u.exec(out.understanding ?? "");
  const mechanic = line ? line[2].replace(/\\b(?:best of \\w+|first to \\w+|game to \\w+|race to \\w+|\\d+v\\d+|wins? the (?:series|match|game)|the series|the match)\\b/gi, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter((w) => w.length > 2) : [];
  const known = Boolean(line) && !/^(?:best of|first to|game to|yes)\b/i.test(line![1]) && mechanic.length >= 4;
  if (known && !/\bdon't know\b/i.test(out.understanding ?? "")) return null;
  const said = /\b(?:at|playing|play|plays|played|game of|round of|called|named)\s+((?:\p{Lu}[\p{L}\p{N}'-]*)(?:\s+\p{Lu}[\p{L}\p{N}'-]*)?)/u.exec(text)?.[1];
  const person = said && rules.sides.some((s) => [s.label, ...(s.members ?? [])].some((n) => n.toLowerCase() === said.toLowerCase()));
  return said && !person ? said : out.activity && out.activity !== "custom" ? out.activity : "";
}


/**
 * "Rishi will not finish his plate" -> "Rishi will finish his plate"; null when the sentence is not
 * a plain negative (or has two negations, which is anyone's guess).
 */
export function positiveForm(label: string): string | null {
  const NEG = /\b(?:will not|won't|wont|is not going to|isn't going to|not going to|can not|cannot|can't|cant|does not|doesn't|doesnt|did not|didn't|will never|never|fails to|fail to)\b/gi;
  const hits = label.match(NEG);
  if (!hits || hits.length !== 1) return null;
  const to: Record<string, string> = { "will not": "will", "won't": "will", wont: "will", "is not going to": "is going to", "isn't going to": "is going to", "not going to": "going to", "can not": "can", cannot: "can", "can't": "can", cant: "can", "does not": "does", "doesn't": "does", doesnt: "does", "did not": "did", "didn't": "did", "will never": "will", never: "", "fails to": "manages to", "fail to": "manage to" };
  return label.replace(NEG, (m) => to[m.toLowerCase()] ?? "").replace(/\s+/g, " ").trim();
}
