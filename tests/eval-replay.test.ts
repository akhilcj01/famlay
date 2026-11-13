import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Case } from "../scripts/eval";

/**
 * Offline timeout replay over the whole eval set (team/research/ai-eval-set.json): every prompt
 * through parseBet with the model timing out on every call (the rules/math draft users see when
 * gpt-5-nano is slow), scored by the eval's scorer. Free and deterministic; guards the fallback
 * against regressions while the live eval (`npm run eval`, cbet only) covers the model.
 *
 * Floors are the scores at eng pass 4 (v1.2, 66 cases): avg 9.77, every case >= 9 except eval-046
 * (6: "Most three (ties push)" with no stated total in the draft), the video-game cases at 10.
 */
vi.mock("openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("openai")>();
  class FakeOpenAI {
    responses = {
      create: async () => {
        throw new real.APIConnectionTimeoutError({ message: "timeout" });
      },
    };
  }
  return { ...real, default: FakeOpenAI, OpenAI: FakeOpenAI };
});
vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, env: () => ({ ...real.env(), OPENAI_MODEL: "gpt-5-nano" }) };
});

const { parseBet } = await import("@/lib/ai/parse");
const { scoreCase } = await import("../scripts/eval");

const FILE = join(__dirname, "../team/research/ai-eval-set.json");
const FLOOR: Record<string, number> = { "eval-046": 6 };
const PERFECT = ["eval-012", "eval-013", "eval-018", "eval-020", "eval-039", "eval-063", "eval-064", "eval-065", "eval-066"];

describe.skipIf(!existsSync(FILE))("eval set: timeout replay (rules/math fallback)", () => {
  it("no hard fails, no case below its floor, average >= 9.7", async () => {
    const key = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "test-key-not-real";
    try {
      const set = JSON.parse(readFileSync(FILE, "utf8")) as { context: { me: string; friends: string[] }; cases: Case[] };
      const me = set.context.me;
      const low: string[] = [];
      let total = 0;
      // eval-067 to eval-081 are the voice-to-bet prompts (set v1.3). They are priced by lib/voice and
      // checked exactly in tests/voice-evals.test.ts, not by this older parseBet path.
      const cases = set.cases.filter((c) => Number(c.id.replace("eval-", "")) <= 66);
      for (const c of cases) {
        const r = await parseBet(c.prompt, { me, friends: set.context.friends, vig: 0, userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } });
        const s = scoreCase(c, r, me);
        total += s.score;
        const floor = PERFECT.includes(c.id) ? 10 : (FLOOR[c.id] ?? 9);
        if (s.hardFails.length || s.score < floor) low.push(`${c.id} ${s.score}/10 (floor ${floor}) ${[...s.hardFails, ...s.notes].join(" · ")}`);
      }
      expect(low).toEqual([]);
      expect(total / cases.length).toBeGreaterThanOrEqual(9.7);
    } finally {
      process.env.OPENAI_API_KEY = key;
    }
  }, 60_000);
});
