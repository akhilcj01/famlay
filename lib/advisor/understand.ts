import "server-only";
import { z } from "zod";
import { aiJsonOutcome } from "../ai/openai";

/**
 * What someone means, read in the conversation it is part of, before Fam acts on it. People talk to
 * Fam the way they would text a friend: "any other good options?", "do the grizzlies game", "what
 * about the late ones", "give me a different line for the memphis game and the washington game".
 * Fixed word patterns cannot keep up with that, so a model first rewrites the latest message as one
 * plain, self-contained request ("3 different NBA player props for the Memphis Grizzlies game"),
 * carrying over from the conversation whatever it leaves out. Fam's own engine then answers that
 * request from its data: the model only says what was meant, it never picks, prices or says who
 * plays for whom. Without the model (off, slow, over budget), the message is used as it was said.
 */
export type Turn = { q: string; answer: string; facts: string[]; game: string | null };
export type NamedLine = { player: string; stat: string; line: number; under: boolean };
export type Understood = {
  /** The request as one self-contained sentence. */
  standalone: string;
  /** It is about the previous answer itself ("why those?", "what does 8 of 10 mean"). */
  aboutLastAnswer: boolean;
  /** Player lines the person named in this message (a slip they placed, a line they ask about), names spelt right. */
  lines: NamedLine[];
  /** A question about what a team gives up to a position. */
  defence: { team: string; position: string; stats: string[] } | null;
  /** Players to take out of what Fam just gave (ruled out, or not wanted). */
  drop: string[];
  /** A parlay they want built now, with everything said about it in this message and the ones before. */
  order: ParlayOrder | null;
};
/**
 * A parlay request read as a whole: which leagues, which day, game lines or player props or both, the
 * legs they named themselves, how many legs in all, and how risky. Carried over from the conversation
 * until they change it, so "no, only today, a mix" keeps the league and the legs they named.
 */
export type ParlayOrder = {
  leagues: string[];
  day: "today" | "tomorrow" | "";
  bets: "games" | "props" | "both" | "";
  /** Legs in the finished parlay, the ones they named included; 0 when never said. */
  total: number;
  style: "safer" | "balanced" | "longshot" | "";
  /** Player lines they want in it, from this message or earlier ones about the same parlay. */
  lines: NamedLine[];
};
export const LINE_STATS = ["points", "rebounds", "assists", "threes", "steals", "blocks", "pra", "pr", "pa", "ra", "doubleDouble", "tripleDouble", "passYards", "passTds", "rushYards", "recYards", "receptions", "touchdowns", "interceptions", "completions", "rushAttempts"] as const;

const INSTRUCTIONS = `You read messages sent to Fam, a sports-betting helper, and rewrite the latest one as ONE plain, self-contained request that Fam's engine will act on. You never answer it.
Rules:
- Keep exactly what the person asked for. Do not add wishes they did not express. Never add a player, a line, a number, an odds price, or which team a player is on.
- Use the conversation for anything the latest message leaves out. Carry over from their earlier request whatever this one does not change: player props or game lines or a parlay, the league, which games (teams or start times), and how risky. How many: what they say now wins ("a prop" or "one" is 1, "a few" is 3); only when they say nothing about it, keep the earlier number.
- When they want others, more, something else, another one, or "any other options", say "different" and keep the same kind of bet and the same games: e.g. "Give me 3 different NBA player props for the Memphis Grizzlies game".
- Name teams by city and nickname: "the Memphis Grizzlies game", "the Washington Wizards game". A word like Washington, Memphis or Jordan next to "game" is a team, not a player.
- Keep a player's name as they said it, or his full name if the conversation makes it clear ("what about green" right after props can mean the player Green: say "Green player props"). Never say what team he is on.
- Start times as "the 7:00 PM games", "the late games". One from each game as "one from each of the ... games". Counts as numbers: "give me 3 ...".
- Plain facts about a player stay plain questions: "What team is P.J. Washington on?", "Is Nikola Jokic playing tonight?", "When does Luka Doncic play next?".
- When they ask to put what Fam just gave together and point at it ("make it a parlay", "parlay those", "combine them"), return exactly: Parlay those picks. A request for a parlay of its own ("give me an NFL parlay", "a 4-leg parlay", "build me one") is NOT that: write it as a new request with its league, size and risk, e.g. "Give me a 5-leg NFL player prop parlay".
- A sport or league named in the latest message (NFL or football, NBA or basketball, NHL or hockey, college football, MLB, soccer) is the only one they want: keep it in the standalone ("NFL only") and drop any other league from earlier. "Do one for football" after a list means the same kind of answer, for that league.
- Asking for stats, numbers, data or proof to back the picks means player props, which come with each player's numbers: say "player props".
- TODAY below is the date the person is asking on. "Tonight", "today" and "tomorrow" are relative to it.
- A question about Fam's previous answer itself (why it picked them, what a number means, how sure it is, explain it): return the latest message unchanged and set about_last_answer to true.
- "lines": ONLY player lines named in the LATEST message itself (a slip they placed, a bet they are thinking of, "should I take Kessler double double"), one item per player and stat. Write each player's real full name, fixing spelling and speech-to-text mistakes when you are sure which current NBA or NFL player is meant ("Jason Tatum" is Jayson Tatum, "damonta sabonis" is Domantas Sabonis, "keonte george" is Keyonte George, "jokic" is Nikola Jokic); when a word cannot be told for sure (speech garble like "checks"), keep it exactly as said. stat is one of the listed keys ("4 threes" is threes, "six assists" is assists 6, a double-double is doubleDouble with line 1). line is the number said ("20 plus" is 20). under is true only for an under. Empty when they name no player line, and never fill it from Fam's own earlier picks.
- "defence_team", "defence_position", "defence_stats": when they ask what a team gives up, allows, or how players do against a team ("how many rebounds do centers get against the jazz", "does phoenix allow centers a lot of points"): the team's full name, the position as one of point guards, shooting guards, small forwards, power forwards, centers, guards, forwards, quarterbacks, running backs, wide receivers, tight ends (when they do not say, the position of the player the conversation is about), and the stats asked about (points, rebounds, assists, threes, blocks, steals; in football receptions, recYards, rushYards, passYards, passTds, touchdowns). Otherwise "", "" and [].
- "drop": players they want taken out of what Fam just gave because he is out, hurt, or not wanted ("looks like maxey is out, give me a different line for that parlay"), as full names. Then the standalone asks to replace them in that same set: "Replace Tyrese Maxey in that parlay with a different NBA player prop". Otherwise [].
- "Your favorite N legs", "the best parlay", "what would you play" with a number is a parlay request: "Give me a 4-leg parlay of your favorite NBA player props".
- Greetings, thanks, or anything that is not about sports or betting: return it unchanged.
- If the latest message already stands on its own, return it unchanged.
- "parlay": fill it when they want Fam to build a parlay (or a set of legs to bet together) now, including a follow-up that changes one they asked for ("no, only today", "make it a mix of game lines and props", "make it 5 legs", "football instead"). Read the WHOLE conversation for it and carry over everything they said earlier about this parlay unless they change it now. Leave is_parlay false for a question about a line or a pick, an explanation, Fam's record, "parlay those" (putting Fam's last picks together), and swapping or dropping a leg of the one just given.
  - leagues: nba, nfl, nhl, ncaaf, ncaab, mlb, epl. A player they named tells the league (Daniel Jones and Foster Moreau are NFL players).
  - day: "today" for today or tonight, "tomorrow", else "" (any day). Use TODAY below.
  - bets: "both" for a mix of game lines and player props; "props" for player props, players, or stats to back it up; "games" for spreads, moneylines, totals or game lines; else "".
  - total: legs in the finished parlay, counting the legs they named. "One leg is X, one leg is Y, I want three more" is 5. 0 when they never said a number.
  - style: safer, balanced or longshot when said, else "".
  - A follow-up that changes the parlay is is_parlay true with everything else kept: after "an NFL parlay for today, one leg is Daniel Jones int, one leg is Foster 1+ reception, three more legs", the message "no I want it only for today, a mix of game lines and player props" is leagues ["nfl"], day "today", bets "both", total 5, and both of those lines.
  - lines: every player line they want in it, from this message and earlier ones about this parlay, with the player's real full name ("foster" with 1+ receptions in an NFL parlay tonight is Foster Moreau, "dj int" is Daniel Jones interceptions). An interception, a pick or an "int" thrown with no number is interceptions line 1. Never lines from Fam's own picks.
Return JSON only.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["standalone", "about_last_answer", "lines", "defence_team", "defence_position", "defence_stats", "drop", "parlay"],
  properties: {
    standalone: { type: "string" },
    about_last_answer: { type: "boolean" },
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["player", "stat", "line", "under"],
        properties: { player: { type: "string" }, stat: { type: "string", enum: [...LINE_STATS] }, line: { type: "number" }, under: { type: "boolean" } },
      },
    },
    defence_team: { type: "string" },
    defence_position: { type: "string" },
    defence_stats: { type: "array", items: { type: "string" } },
    drop: { type: "array", items: { type: "string" } },
    parlay: {
      type: "object",
      additionalProperties: false,
      required: ["is_parlay", "leagues", "day", "bets", "total", "style", "lines"],
      properties: {
        is_parlay: { type: "boolean" },
        leagues: { type: "array", items: { type: "string", enum: ["nba", "nfl", "nhl", "ncaaf", "ncaab", "mlb", "epl"] } },
        day: { type: "string", enum: ["today", "tomorrow", ""] },
        bets: { type: "string", enum: ["games", "props", "both", ""] },
        total: { type: "number" },
        style: { type: "string", enum: ["safer", "balanced", "longshot", ""] },
        lines: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["player", "stat", "line", "under"],
            properties: { player: { type: "string" }, stat: { type: "string", enum: [...LINE_STATS] }, line: { type: "number" }, under: { type: "boolean" } },
          },
        },
      },
    },
  },
};
const zOut = z.object({
  standalone: z.string().trim().min(2).max(400),
  about_last_answer: z.boolean(),
  lines: z.array(z.object({ player: z.string().trim().min(2).max(60), stat: z.enum(LINE_STATS), line: z.number().min(0).max(700), under: z.boolean() })).max(10).catch([]),
  defence_team: z.string().max(60).catch(""),
  defence_position: z.string().max(40).catch(""),
  defence_stats: z.array(z.string().max(20)).max(6).catch([]),
  drop: z.array(z.string().max(60)).max(6).catch([]),
  parlay: z
    .object({
      is_parlay: z.boolean(),
      leagues: z.array(z.enum(["nba", "nfl", "nhl", "ncaaf", "ncaab", "mlb", "epl"])).max(7).catch([]),
      day: z.enum(["today", "tomorrow", ""]).catch(""),
      bets: z.enum(["games", "props", "both", ""]).catch(""),
      total: z.number().min(0).max(12).catch(0),
      style: z.enum(["safer", "balanced", "longshot", ""]).catch(""),
      lines: z.array(z.object({ player: z.string().trim().min(2).max(60), stat: z.enum(LINE_STATS), line: z.number().min(0).max(700), under: z.boolean() })).max(8).catch([]),
    })
    .nullable()
    .catch(null),
});

/** What came before, kept short: each question, the start of the answer, and the lines it gave. */
export function conversationText(history: Turn[]): string {
  return history
    .slice(-4)
    .map((t) => {
      const lines = t.facts.slice(0, 8).map((f) => `  - ${f.slice(0, 160)}`);
      return [`Person: ${t.q}`, `Fam${t.game ? ` (${t.game})` : ""}: ${t.answer.replace(/\s+/g, " ").slice(0, 400)}`, ...(lines.length ? ["  Lines Fam gave:", ...lines] : [])].join("\n");
    })
    .join("\n\n");
}

export async function understand(question: string, history: Turn[], userId?: string | null): Promise<Understood | null> {
  const r = await aiJsonOutcome({
    kind: "advisor-understand",
    instructions: INSTRUCTIONS,
    input: `TODAY: ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date())} (US Eastern)\n\n${history.length ? `CONVERSATION SO FAR:\n${conversationText(history)}\n\n` : ""}LATEST MESSAGE: ${question}`,
    schemaName: "understood",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    deadline: Date.now() + 20_000,
    maxOutputTokens: 2000,
    userId,
  }).catch(() => null);
  if (!r?.ok) return null;
  const v = r.value;
  return {
    standalone: v.standalone,
    aboutLastAnswer: v.about_last_answer,
    lines: v.lines.map((l) => ({ ...l, line: l.stat === "doubleDouble" || l.stat === "tripleDouble" ? 1 : l.line })).filter((l) => l.line > 0),
    defence: v.defence_team.trim().length >= 3 && v.defence_position.trim() ? { team: v.defence_team.trim(), position: v.defence_position.trim(), stats: v.defence_stats } : null,
    drop: v.drop.filter((d) => d.trim().length >= 3),
    order: v.parlay?.is_parlay
      ? { leagues: v.parlay.leagues, day: v.parlay.day, bets: v.parlay.bets, total: Math.round(v.parlay.total), style: v.parlay.style, lines: v.parlay.lines.map((l) => ({ ...l, line: l.stat === "doubleDouble" || l.stat === "tripleDouble" ? 1 : l.line })).filter((l) => l.line > 0) }
      : null,
  };
}
