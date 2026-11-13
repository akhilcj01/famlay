/**
 * Catalog templates as one-tap bets (DIRECTION §4.12 B, §4.11; QA P1 "cold-start tile stopped at
 * clarify"). A cold-start tile, a "Try instead" chip or any other catalog chip never asks a
 * question: /api/parse runs the template in template mode (lib/ai/parse.ts `template`), which
 * skips every clarify path and falls back to the rules parser's draft if the model asks or balks.
 *
 * Catalog prompts use example people (AJ, Rishi, TJ, Akhil). On the way out they become the user
 * and "the other side": the single other member of the current group if there is exactly one,
 * otherwise "A friend" (an editable chip; Send then shares the invite link). Pure, no server deps,
 * so the composer reuses `relabelBet` when the user renames the other side.
 */
import catalog from "./bet-catalog.json";
import type { BehaviorCtx } from "./ai/behavior";
import { TRY_INSTEAD } from "./ai/behavior";
import type { ParsedBet } from "./odds/types";

export type CatalogEntry = { id: string; category: string; title: string; prompt: string; tags: string[] };

const BY_ID = new Map<string, CatalogEntry>((catalog.templates as CatalogEntry[]).map((t) => [t.id, t]));

export const A_FRIEND = "A friend";

/** The seat the rules parser fills when a 1v1 prompt names nobody else (lib/nl/parse.ts fcSides). */
const OPPONENT = "Opponent";

/** The example people catalog prompts are written with. The first one stands for the user. */
export const EXAMPLE_PEOPLE = ["AJ", "Rishi", "TJ", "Akhil"] as const;

export function catalogTemplate(id: string | null | undefined): CatalogEntry | null {
  return (id && BY_ID.get(id)) || null;
}

/** One tap from a cold-start tile (or a catalog chip that links out) to the composer's Send-ready tile. */
export const templateHref = (id: string) => `/new?t=${encodeURIComponent(id)}&go=1`;

/**
 * The other side, per Design: exactly one other member in the current group -> that person;
 * a bigger group, nobody yet, or no group -> "A friend".
 */
export function defaultOtherSide(otherMembers: string[] | null | undefined): string {
  const others = [...new Set((otherMembers ?? []).filter(Boolean))];
  return others.length === 1 ? others[0] : A_FRIEND;
}

/**
 * The prompt the composer may run in template mode for `id`: the catalog prompt, or one of the
 * curated "Try instead" prompts for that id (with {f}/{me} filled the same way the refusal did).
 * Anything else (the user edited the text) is a normal parse and may clarify. Null if `id` is unknown.
 */
export function templatePromptFor(id: string, text: string | null | undefined, ctx: BehaviorCtx = {}): string | null {
  const t = catalogTemplate(id);
  if (!t) return null;
  const want = (text ?? "").replace(/\s+/g, " ").trim();
  if (!want || want === t.prompt) return t.prompt;
  const f = (ctx.friends ?? []).find((x) => x && x !== ctx.me) ?? "TJ";
  for (const ideas of Object.values(TRY_INSTEAD)) {
    for (const idea of ideas) {
      if (idea.id !== id) continue;
      const filled = idea.prompt.replaceAll("{f}", f).replaceAll("{me}", ctx.me ?? "me");
      if (filled === want) return filled;
    }
  }
  return null;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replace whole-word names (case-sensitive, possessives kept: "Akhil's" -> "A friend's"). */
export function renameIn(s: string, map: Record<string, string>): string {
  const keys = Object.keys(map).filter((k) => k && map[k] !== k);
  if (!keys.length) return s;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${keys.sort((a, b) => b.length - a.length).map(esc).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return s.replace(re, (m) => map[m] ?? m);
}

type Relabelable = Pick<ParsedBet, "title" | "participants" | "markets" | "input">;

/** Apply a name map to everything a preview shows: title, participants, market and outcome labels. */
export function relabelBet<T extends Relabelable>(bet: T, map: Record<string, string>): T {
  const r = (s: string) => renameIn(s, map);
  const participants = [...new Set(bet.participants.map(r))];
  return {
    ...bet,
    title: r(bet.title),
    participants,
    markets: bet.markets.map((m) => ({ ...m, label: r(m.label), outcomes: m.outcomes.map((o) => ({ ...o, label: r(o.label) })) })),
    input: bet.input.template === "ANY" ? { ...bet.input, participants } : bet.input,
  };
}

/**
 * Example people -> real sides. "AJ" (or the first example named, when the prompt has no "I/me"
 * side) becomes the user; the next one becomes the other side; any further ones become
 * "Friend 3", "Friend 4" (editable in Edit lines, like any name). A name that already is the user
 * or one of their friends stays as is.
 */
export function examplePeopleMap(bet: Relabelable, a: { me: string; otherSide: string; keep?: string[] }): Record<string, string> {
  const hay = [bet.title, ...bet.participants, ...bet.markets.flatMap((m) => [m.label, ...m.outcomes.map((o) => o.label)])].join(" | ");
  const present = EXAMPLE_PEOPLE.filter((n) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, "u").test(hay)).filter((n) => !(a.keep ?? []).includes(n) && n !== a.me);
  const meIn = bet.participants.includes(a.me);
  const map: Record<string, string> = {};
  let extra = 3;
  let otherUsed = false;
  for (const n of present) {
    if (n === "AJ" && !meIn) map[n] = a.me;
    else if (!otherUsed) {
      map[n] = a.otherSide;
      otherUsed = true;
    } else map[n] = `Friend ${extra++}`;
  }
  // The rules parser's empty seat ("Opponent", e.g. an FC prompt naming nobody) is the other side too.
  // (Repair drops it from participants as a non-name, so look for it in the labels.)
  if (!otherUsed && a.otherSide !== OPPONENT && !(a.keep ?? []).includes(OPPONENT) && new RegExp(`(?<![\\p{L}\\p{N}])${OPPONENT}(?![\\p{L}\\p{N}])`, "u").test(hay)) map[OPPONENT] = a.otherSide;
  return map;
}
