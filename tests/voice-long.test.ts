import { describe, expect, it } from "vitest";
import { voiceBetActionSchema } from "@/lib/voice/action-schema";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { withSuggestions } from "@/lib/voice/suggest";
import { VOICE_TEXT_MAX, voiceBetRequestSchema, zVoiceBetParse } from "@/lib/voice/types";

/**
 * No practical limit on what a user types or dictates: 5000+ characters go through the parser, the
 * parse route's schema and the send action's schema. Only the 20000-character safety bound refuses.
 */
const OWNER =
  "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh. Team RN is Rohan and Nihal, team RH is Roshan and Hitesh. Rohan has played about 200 games and won 120. Nihal has played 50 and won 15. Roshan has played 300 and won 200, Hitesh has played 20 and won 5. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina.";
const FILLER = " Honestly it could go either way and we have been arguing about it since lunch.";
const long = (n: number) => {
  let t = OWNER;
  while (t.length < n) t += FILLER;
  return t;
};

describe("long descriptions", () => {
  it("the safety bound is 20000 characters and nothing lower says no", () => {
    expect(VOICE_TEXT_MAX).toBe(20000);
    for (const n of [1300, 4100, 5200, 12000, 19900]) {
      const text = long(n).slice(0, Math.max(n, OWNER.length));
      expect(voiceBetRequestSchema.safeParse({ text }).success).toBe(true);
      expect(voiceBetRequestSchema.safeParse({ text: "First to 11", answer: text }).success).toBe(true);
    }
    expect(voiceBetRequestSchema.safeParse({ text: "x".repeat(20001) }).success).toBe(false);
  });

  it("the parser reads all of it: a fact said after character 5000 still counts", () => {
    const head = "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh." + FILLER.repeat(70);
    expect(head.length).toBeGreaterThan(5000);
    const text = `${head} Team RN is Rohan and Nihal, team RH is Roshan and Hitesh. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina.`;
    const t0 = Date.now();
    const p = parseVoiceBet(text, { me: "Rohan", friends: [] });
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    expect(p.sides.map((s) => s.label)).toEqual(["Team RN", "Team RH"]);
    expect(p.teams).toHaveLength(2);
    expect(p.chance).toBeGreaterThan(0.5);
  });

  it("the send action's schema takes the whole text with the parse", () => {
    const text = long(5600);
    expect(text.length).toBeGreaterThan(5000);
    const parse = withSuggestions(parseVoiceBet(text, { me: "Rohan", friends: [] }));
    const input = { parse, text, selectedLines: parse.lines.map((_, i) => i), parlay: true, parlayPicks: { "0": 1, "1": 0 }, stakeType: "POINTS" as const, stakeAmount: 100, groupId: null };
    const r = voiceBetActionSchema.safeParse(input);
    expect(r.success).toBe(true);
    expect(r.success && r.data.text).toBe(text);
    expect(voiceBetActionSchema.safeParse({ parse, text: long(19000) }).success).toBe(true);
    expect(voiceBetActionSchema.safeParse({ parse, text: "x".repeat(20001) }).success).toBe(false);
    // The bet's prompt stays the first 280 characters.
    const built = voiceBetToCreatePayload(parse, { transcript: text });
    expect(built.ok && (built.payload.input as { prompt: string }).prompt).toBe(text.slice(0, 280));
  });
});
