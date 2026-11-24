import { describe, expect, it } from "vitest";
import { addGame, distribution, newState, overChance, projectTeam, type Line } from "@/lib/model/nba";

/** Ten games of a five-man rotation plus a bench, the star taking most of the shots. */
function season(withStar = true) {
  const st = newState();
  const roster = [
    { id: "star", pos: "G", min: 36, pts: 30, reb: 5, ast: 8 },
    { id: "wing", pos: "F", min: 32, pts: 14, reb: 6, ast: 3 },
    { id: "big", pos: "C", min: 30, pts: 12, reb: 11, ast: 2 },
    { id: "guard", pos: "G", min: 30, pts: 12, reb: 3, ast: 5 },
    { id: "fwd", pos: "F", min: 28, pts: 10, reb: 5, ast: 2 },
    { id: "bench1", pos: "G", min: 24, pts: 9, reb: 2, ast: 3 },
    { id: "bench2", pos: "F", min: 22, pts: 7, reb: 4, ast: 1 },
    { id: "bench3", pos: "C", min: 18, pts: 6, reb: 5, ast: 1 },
    { id: "bench4", pos: "G", min: 20, pts: 6, reb: 2, ast: 2 },
  ];
  for (let g = 0; g < 12; g++) {
    const date = new Date(Date.UTC(2025, 10, 1 + g)).toISOString();
    const lines: Line[] = [];
    for (const p of roster) {
      if (!withStar && p.id === "star") continue;
      lines.push({ gameId: `g${g}`, date, playerId: p.id, name: p.id, team: "AAA", opp: "BBB", pos: p.pos, starter: p.min >= 28, minutes: p.min, stats: { points: p.pts + (g % 3) - 1, rebounds: p.reb, assists: p.ast, threes: Math.round(p.pts / 8), steals: 1, blocks: 1 } });
      lines.push({ gameId: `g${g}`, date, playerId: `o-${p.id}`, name: `o-${p.id}`, team: "BBB", opp: "AAA", pos: p.pos, starter: p.min >= 28, minutes: p.min, stats: { points: p.pts, rebounds: p.reb, assists: p.ast, threes: 1, steals: 1, blocks: 1 } });
    }
    addGame(st, lines);
  }
  return { st, roster };
}

describe("the NBA projection", () => {
  it("projects a player near what he has been doing", () => {
    const { st, roster } = season();
    const pr = projectTeam(st, "AAA", "BBB", roster.map((p) => p.id));
    const star = pr.find((p) => p.playerId === "star")!;
    expect(star.minutes).toBeGreaterThan(32);
    expect(star.minutes).toBeLessThan(40);
    expect(star.mean.points).toBeGreaterThan(25);
    expect(star.mean.points).toBeLessThan(34);
  });

  it("gives the star's minutes and shots to the players who are left when he sits", () => {
    const { st, roster } = season();
    const all = projectTeam(st, "AAA", "BBB", roster.map((p) => p.id));
    const without = projectTeam(st, "AAA", "BBB", roster.filter((p) => p.id !== "star").map((p) => p.id));
    for (const id of ["wing", "guard", "bench1"]) {
      const a = all.find((p) => p.playerId === id)!;
      const b = without.find((p) => p.playerId === id)!;
      expect(b.minutes).toBeGreaterThan(a.minutes);
      expect(b.mean.points).toBeGreaterThan(a.mean.points);
    }
  });

  it("prices every line from one distribution that adds up", () => {
    const { st, roster } = season();
    const star = projectTeam(st, "AAA", "BBB", roster.map((p) => p.id)).find((p) => p.playerId === "star")!;
    const d = distribution(star, "points");
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    const mean = d.reduce((a, p, x) => a + p * x, 0);
    expect(Math.abs(mean - star.mean.points)).toBeLessThan(0.5);
    const ladder = [19.5, 24.5, 29.5, 34.5, 39.5].map((l) => overChance(d, l));
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]).toBeLessThan(ladder[i - 1]);
    expect(overChance(d, 19.5)).toBeGreaterThan(0.7);
    expect(overChance(d, 44.5)).toBeLessThan(0.05);
  });

  it("prices a sum of stats from its parts", () => {
    const { st, roster } = season();
    const big = projectTeam(st, "AAA", "BBB", roster.map((p) => p.id)).find((p) => p.playerId === "big")!;
    const d = distribution(big, "pra");
    const mean = d.reduce((a, p, x) => a + p * x, 0);
    expect(Math.abs(mean - (big.mean.points + big.mean.rebounds + big.mean.assists))).toBeLessThan(0.6);
  });

  it("knows nothing of a player it has never seen", () => {
    const { st } = season();
    expect(projectTeam(st, "AAA", "BBB", ["nobody"])).toEqual([]);
  });
});
