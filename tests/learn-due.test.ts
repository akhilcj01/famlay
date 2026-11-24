import { describe, expect, it } from "vitest";
import { learnDue, type LearnRun } from "@/lib/advisor/learn";

// 2026-11-24 is Eastern Standard Time: ET = UTC − 5.
const at = (hhmm: string) => Date.parse(`2026-11-24T${hhmm}:00-05:00`);
const TODAY = "20261124";
const run = (o: Partial<LearnRun> = {}): LearnRun => ({ at: new Date(at("07:01")).toISOString(), day: TODAY, ok: true, failed: [], graded: 300, tunedOn: 5000, logged: 1200, ...o });

describe("learnDue", () => {
  it("waits for the daily cron before catching up", () => {
    expect(learnDue(null, at("07:10"), TODAY)).toBeNull();
    expect(learnDue(null, at("07:30"), TODAY)).toBe("learn");
  });
  it("catches up a morning run that never happened today", () => {
    expect(learnDue(run({ day: "20261123" }), at("09:00"), TODAY)).toBe("learn");
  });
  it("retries a failed run, but at most once an hour", () => {
    expect(learnDue(run({ ok: false, failed: ["snapshot"], tried: new Date(at("09:00")).toISOString() }), at("09:15"), TODAY)).toBeNull();
    expect(learnDue(run({ ok: false, failed: ["snapshot"], tried: new Date(at("09:00")).toISOString() }), at("10:00"), TODAY)).toBe("learn");
  });
  it("leaves a clean run alone until the evening top-up, then tops up once", () => {
    expect(learnDue(run(), at("12:00"), TODAY)).toBeNull();
    expect(learnDue(run(), at("17:00"), TODAY)).toBe("topUp");
    expect(learnDue(run({ topUp: true }), at("19:00"), TODAY)).toBeNull();
  });
});
