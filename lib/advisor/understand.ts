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
export type Understood = {
  /** The request as one self-contained sentence. */
  standalone: string;
  /** It is about the previous answer itself ("why those?", "what does 8 of 10 mean"). */
  aboutLastAnswer: boolean;
};

const INSTRUCTIONS = `You read messages sent to Fam, a sports-betting helper, and rewrite the latest one as ONE plain, self-contained request that Fam's engine will act on. You never answer it.
Rules:
- Keep exactly what the person asked for. Do not add wishes they did not express. Never add a player, a line, a number, an odds price, or which team a player is on.
- Use the conversation for anything the latest message leaves out. Carry over from their earlier request whatever this one does not change: player props or game lines or a parlay, the league, which games (teams or start times), and how risky. How many: what they say now wins ("a prop" or "one" is 1, "a few" is 3); only when they say nothing about it, keep the earlier number.
- When they want others, more, something else, another one, or "any other options", say "different" and keep the same kind of bet and the same games: e.g. "Give me 3 different NBA player props for the Memphis Grizzlies game".
- Name teams by city and nickname: "the Memphis Grizzlies game", "the Washington Wizards game". A word like Washington, Memphis or Jordan next to "game" is a team, not a player.
- Keep a player's name as they said it, or his full name if the conversation makes it clear ("what about green" right after props can mean the player Green: say "Green player props"). Never say what team he is on.
- Start times as "the 7:00 PM games", "the late games". One from each game as "one from each of the ... games". Counts as numbers: "give me 3 ...".
- Plain facts about a player stay plain questions: "What team is P.J. Washington on?", "Is Nikola Jokic playing tonight?", "When does Luka Doncic play next?".
- When they ask to put what Fam just gave together ("make it a parlay", "parlay those", "combine them"), return exactly: Parlay those picks.
- A question about Fam's previous answer itself (why it picked them, what a number means, how sure it is, explain it): return the latest message unchanged and set about_last_answer to true.
- Greetings, thanks, or anything that is not about sports or betting: return it unchanged.
- If the latest message already stands on its own, return it unchanged.
Return JSON only.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["standalone", "about_last_answer"],
  properties: { standalone: { type: "string" }, about_last_answer: { type: "boolean" } },
};
const zOut = z.object({ standalone: z.string().trim().min(2).max(400), about_last_answer: z.boolean() });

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
    input: `${history.length ? `CONVERSATION SO FAR:\n${conversationText(history)}\n\n` : ""}LATEST MESSAGE: ${question}`,
    schemaName: "understood",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    deadline: Date.now() + 6_000,
    maxOutputTokens: 1500,
    userId,
  }).catch(() => null);
  if (!r?.ok) return null;
  return { standalone: r.value.standalone, aboutLastAnswer: r.value.about_last_answer };
}
