import "server-only";
import { z } from "zod";
import { env } from "../env";
import type { Suggestion } from "../personalize";
import { aiJson } from "./openai";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["id", "title"], properties: { id: { type: "string" }, title: { type: "string" } } },
    },
  },
};
const zOut = z.object({ items: z.array(z.object({ id: z.string(), title: z.string().min(3).max(70) })) });

/** Optionally punch up suggestion titles with the cheap model. Cached per user per day. */
export async function phraseSuggestions(items: Suggestion[], userId: string): Promise<Suggestion[]> {
  if (!items.length || env().AI_PHRASE_SUGGESTIONS === "0") return items;
  const day = new Date().toISOString().slice(0, 10);
  const r = await aiJson({
    kind: "phrase",
    instructions:
      "Rewrite each bet suggestion title for a fun friends betting app: ≤ 50 chars, punchy, keep every name and number, no emoji, no hashtags. Return the same ids.",
    input: JSON.stringify(items.map((s) => ({ id: s.id, title: s.title, context: s.reason }))),
    schemaName: "titles",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    userId,
    cacheExtra: day,
    maxOutputTokens: 1200,
  });
  if (!r) return items;
  const byId = new Map(r.value.items.map((i) => [i.id, i.title]));
  return items.map((s) => ({ ...s, title: byId.get(s.id) ?? s.title }));
}
