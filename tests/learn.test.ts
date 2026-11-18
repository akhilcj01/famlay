import { describe, expect, it } from "vitest";
import { START, calibration, dayOfEvent, estimate, hitLine, lossOf, recordOf, trustCap, tune, type Features, type Sample } from "@/lib/advisor/learn";
import { parseDepth, parseInjuries, parseTeams, sitChance } from "@/lib/sports/roster";

const f = (o: Partial<Features> = {}): Features => ({ m: 0.5, hit: 5, of: 10, seasonHit: 10, seasonOf: 20, def: 0, mates: 0, sit: 0, ...o });

describe("estimate", () => {
  it("is the market's chance when nothing else says otherwise", () => {
    expect(estimate(f())).toBeCloseTo(0.5, 2);
  });
  it("moves up for a hot player, a soft defence and a teammate out, and down when he may sit", () => {
    const base = estimate(f());
    expect(estimate(f({ hit: 9, seasonHit: 16 }))).toBeGreaterThan(base);
    expect(estimate(f({ def: 0.15 }))).toBeGreaterThan(base);
    expect(estimate(f({ mates: 0.2 }))).toBeGreaterThan(base);
    expect(estimate(f({ sit: 0.4 }))).toBeLessThan(base);
  });
  it("cannot be pushed past 3% or 97%", () => {
    expect(estimate(f({ m: 0.95, hit: 10, seasonHit: 20, def: 0.5, mates: 0.4 }))).toBeLessThanOrEqual(0.97);
    expect(estimate(f({ m: 0.03, hit: 0, seasonHit: 0, def: -0.5 }))).toBeGreaterThanOrEqual(0.03);
  });
  it("with every weight at zero is exactly the market", () => {
    expect(estimate(f({ m: 0.62, hit: 10, def: 0.4 }), { history: 0, defence: 0, mates: 0, doubt: 0 })).toBeCloseTo(0.62, 3);
  });
});

/** A made-up season where the truth is known: lines hit at a chance the test sets. */
function world(n: number, truth: (x: Features) => number, seed = 7): Sample[] {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const x = f({ m: 0.3 + rand() * 0.4, hit: Math.floor(rand() * 11), of: 10, seasonHit: Math.floor(rand() * 21), seasonOf: 20, def: (rand() - 0.5) * 0.6, mates: rand() < 0.2 ? rand() * 0.3 : 0 });
    out.push({ f: x, won: rand() < truth(x) });
  }
  return out;
}

describe("tune", () => {
  it("keeps the starting weights until enough lines are graded", () => {
    const t = tune(world(40, (x) => x.m));
    expect(t.weights).toEqual(START);
    expect(t.n).toBe(40);
  });
  it("learns to trust the market when the market is right", () => {
    const t = tune(world(4000, (x) => x.m));
    expect(t.weights.history).toBeLessThanOrEqual(0.2);
    expect(t.weights.defence).toBeLessThanOrEqual(0.4);
    // It is never meaningfully worse than the market on the lines it was fitted to.
    expect(t.loss).toBeLessThanOrEqual(t.marketLoss + 0.002);
  });
  it("learns to lean on the defence when the defence really matters", () => {
    const truth = (x: Features) => 1 / (1 + Math.exp(-(Math.log(x.m / (1 - x.m)) + 1.5 * x.def)));
    const samples = world(5000, truth);
    const t = tune(samples);
    expect(t.weights.defence).toBeGreaterThanOrEqual(1);
    expect(t.loss).toBeLessThan(t.marketLoss);
    expect(lossOf(samples, t.weights)).toBeLessThan(lossOf(samples, START));
  });
  it("reads an under as the other side of the line", () => {
    const s: Sample[] = [{ f: f({ m: 0.8 }), won: true, under: true }];
    expect(lossOf(s, null)).toBeCloseTo(-Math.log(0.2), 3);
  });
});

describe("calibration and records", () => {
  it("buckets chances and counts how often they hit", () => {
    const b = calibration([
      { p: 0.6, won: true },
      { p: 0.62, won: false },
      { p: 0.9, won: true },
    ]);
    expect(b.find((x) => x.from === 0.55)).toMatchObject({ n: 2, hit: 0.5 });
    expect(b.find((x) => x.from === 0.75)).toMatchObject({ n: 1, hit: 1 });
  });
  it("scores a source at the market's fair price, voids and opens aside", () => {
    const r = recordOf([
      { status: "WON", market: 0.5, under: false },
      { status: "LOST", market: 0.5, under: false },
      { status: "VOID", market: 0.5, under: false },
      { status: "OPEN", market: null, under: false },
      { status: "WON", market: 0.75, under: true },
    ]);
    expect(r).toMatchObject({ graded: 3, won: 2, void: 1, open: 1 });
    // +1, −1, and an under at 25% that pays 3 to 1: (1 − 1 + 3) / 3.
    expect(r.perBet).toBeCloseTo(1, 5);
  });
  it("grades overs and unders", () => {
    expect(hitLine(25, 24.5, false)).toBe(true);
    expect(hitLine(24, 24.5, false)).toBe(false);
    expect(hitLine(10, 11.5, true)).toBe(true);
  });
  it("reads the game day off an exchange code", () => {
    expect(dayOfEvent("26NOV17NYKTOR")).toBe("20261117");
    expect(dayOfEvent("27JAN03LALBOS")).toBe("20270103");
    expect(dayOfEvent("nonsense")).toBeNull();
  });
});

describe("depth charts and the injury report", () => {
  const spot = (abbr: string, people: [string, string][]) => ({ position: { abbreviation: abbr }, athletes: people.map(([id, displayName]) => ({ id, displayName })) });
  it("gives each player the position he is listed highest at", () => {
    const json = { team: { abbreviation: "DAL" }, depthchart: [{ positions: { pg: spot("PG", [["1", "Kyrie Irving"], ["2", "Marcus Sasser"]]), sg: spot("SG", [["3", "Caleb Martin"], ["2", "Marcus Sasser"], ["4", "x"], ["1", "Kyrie Irving"]]), c: spot("C", [["5", "Daniel Gafford"]]) } }] };
    const d = parseDepth("nba", json);
    expect(d.find((e) => e.id === "1")).toMatchObject({ pos: "PG", rank: 0, team: "DAL" });
    expect(d.find((e) => e.id === "2")).toMatchObject({ pos: "PG", rank: 1 });
    expect(d.find((e) => e.id === "5")).toMatchObject({ pos: "C", rank: 0 });
  });
  it("keeps football's skill positions only", () => {
    const json = { team: { abbreviation: "KC" }, depthchart: [{ positions: { qb: spot("QB", [["10", "Patrick Mahomes"]]), wr1: spot("WR", [["11", "Rashee Rice"]]), lt: spot("LT", [["12", "Tackle"]]) } }] };
    expect(parseDepth("nfl", json).map((e) => e.pos).sort()).toEqual(["QB", "WR"]);
  });
  it("reads nothing from a broken page", () => {
    expect(parseDepth("nba", null)).toEqual([]);
    expect(parseDepth("nba", { depthchart: "x" })).toEqual([]);
    expect(parseInjuries({ injuries: [{}] })).toEqual([]);
    expect(parseTeams({})).toEqual([]);
  });
  it("reads the injury report with the player's id from his card link", () => {
    const json = { injuries: [{ displayName: "Atlanta Hawks", injuries: [{ status: "Out", shortComment: "Landale (hip) won't play Wednesday.", date: "2026-11-17T23:07Z", details: { returnDate: "2026-11-20" }, athlete: { displayName: "Jock Landale", links: [{ href: "https://www.espn.com/nba/player/_/id/3146557/jock-landale" }] } }] }] };
    expect(parseInjuries(json)).toEqual([{ id: "3146557", name: "Jock Landale", teamName: "Atlanta Hawks", status: "Out", note: "Landale (hip) won't play Wednesday.", date: "2026-11-17T23:07Z", returnDate: "2026-11-20" }]);
  });
  it("turns a status into how likely he sits", () => {
    expect(sitChance("Out")).toBe(1);
    expect(sitChance("Doubtful")).toBe(0.75);
    expect(sitChance("Questionable")).toBe(0.4);
    expect(sitChance("Day-To-Day")).toBe(0.25);
    expect(sitChance("Active")).toBe(0);
  });
});

describe("Fam stays near the market until its record earns more", () => {
  // Hartenstein 4+ assists the night Fam said 69% against a 56% market: hot lately, a teammate out, a soft defence.
  const hot = { m: 0.56, hit: 7, of: 10, seasonHit: 10, seasonOf: 14, def: 0.15, mates: 0.3, sit: 0 };

  it("never lands more than the cap from the market", () => {
    const p = estimate(hot, START, trustCap(null));
    expect(p).toBeGreaterThan(0.56);
    expect(p).toBeLessThanOrEqual(0.61 + 1e-9);
    expect(estimate({ ...hot, hit: 0, seasonHit: 1, def: -0.3, mates: -0.3 }, START, 0.05)).toBeGreaterThanOrEqual(0.51 - 1e-9);
  });

  it("starts with small weights, so the raw number is already modest", () => {
    expect(estimate(hot, START)).toBeLessThan(0.66);
  });

  it("allows more only for a record that beats the market", () => {
    expect(trustCap(null)).toBe(0.05);
    expect(trustCap({ n: 40, loss: 0.5, marketLoss: 0.6 })).toBe(0.05);
    expect(trustCap({ n: 300, loss: 0.7, marketLoss: 0.68 })).toBe(0.03);
    expect(trustCap({ n: 300, loss: 0.66, marketLoss: 0.68 })).toBe(0.07);
    expect(trustCap({ n: 3000, loss: 0.66, marketLoss: 0.68 })).toBe(0.1);
  });
});
