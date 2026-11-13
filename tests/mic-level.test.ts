import { describe, expect, it } from "vitest";
import { breathLevel, fmtElapsed, levelFromRms, rms, rmsFromBytes, smoothLevel, staticProfile, TRACE_BARS } from "@/lib/mic-level";

describe("listening strip helpers (§4.13)", () => {
  it("formats elapsed time as m:ss", () => {
    expect(fmtElapsed(0)).toBe("0:00");
    expect(fmtElapsed(4_200)).toBe("0:04");
    expect(fmtElapsed(59_999)).toBe("0:59");
    expect(fmtElapsed(65_000)).toBe("1:05");
    expect(fmtElapsed(720_000)).toBe("12:00");
    expect(fmtElapsed(-50)).toBe("0:00");
    expect(fmtElapsed(Number.NaN)).toBe("0:00");
  });

  it("computes RMS from float and byte samples", () => {
    expect(rms([])).toBe(0);
    expect(rms([0.5, -0.5, 0.5, -0.5])).toBeCloseTo(0.5);
    expect(rmsFromBytes([128, 128, 128])).toBe(0);
    expect(rmsFromBytes([192, 64, 192, 64])).toBeCloseTo(0.5);
  });

  it("maps RMS to a 0..1 level on a dB scale", () => {
    expect(levelFromRms(0)).toBe(0);
    expect(levelFromRms(-1)).toBe(0);
    expect(levelFromRms(Number.NaN)).toBe(0);
    expect(levelFromRms(0.001)).toBe(0); // -60 dBFS: room tone stays flat
    expect(levelFromRms(1)).toBe(1); // 0 dBFS clips to full
    const quiet = levelFromRms(0.01);
    const voice = levelFromRms(0.08);
    expect(quiet).toBeGreaterThan(0);
    expect(voice).toBeGreaterThan(quiet);
    expect(voice).toBeLessThanOrEqual(1);
  });

  it("smooths: rises faster than it falls, and settles on the target", () => {
    const up = smoothLevel(0, 1);
    const down = 1 - smoothLevel(1, 0);
    expect(up).toBeGreaterThan(down);
    let v = 0;
    for (let i = 0; i < 30; i++) v = smoothLevel(v, 0.6);
    expect(v).toBeCloseTo(0.6, 3);
  });

  it("breathes calmly: deterministic, bounded, symmetric, center leads", () => {
    for (let t = 0; t < 5000; t += 137) {
      for (let i = 0; i < TRACE_BARS; i++) {
        const v = breathLevel(t, i);
        expect(v).toBeGreaterThanOrEqual(0.18);
        expect(v).toBeLessThanOrEqual(0.62);
        expect(breathLevel(t, i)).toBe(v); // no randomness
        expect(breathLevel(t, TRACE_BARS - 1 - i)).toBeCloseTo(v, 10);
      }
    }
    expect(breathLevel(1200, 3)).toBeGreaterThan(breathLevel(1200, 0)); // peak of the breath
    expect(breathLevel(0, 3)).toBeCloseTo(0.18); // starts at rest
  });

  it("gives reduced motion a static mid-level arch", () => {
    const p = staticProfile();
    expect(p).toHaveLength(TRACE_BARS);
    expect(p[3]).toBe(0.5);
    expect(p[0]).toBeCloseTo(0.3);
    expect(p[0]).toBe(p[6]);
  });
});
