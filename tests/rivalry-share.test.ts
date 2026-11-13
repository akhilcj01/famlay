import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PublicRivalry } from "@/components/rivalry/PublicRivalry";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { rivalryCard } from "@/lib/rivalry-card";
import { loadRivalryShare } from "@/lib/rivalry-load";
import { publicHost, rivalryShareView } from "@/lib/rivalry-share";

const db = new PrismaClient();
const tag = Date.now().toString(36).slice(-5);
const A = `Ana${tag}`;
const B = `Bo${tag}`;
const input: AnyInput = { template: "ANY", prompt: "t", participants: ["A", "B"], category: "other" };
let aId = "";
let bId = "";

/** One settled head-to-head bet: A on side a, B on side b, `winner` wins. */
async function play(title: string, stakeType: string, stakeAmount: number, winner: "a" | "b", day: number, groupId?: string) {
  const at = new Date(Date.UTC(2026, 10, day, 15));
  const bet = await createBet(db, {
    creatorId: aId,
    title,
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Side A", prob: 0.5 }, { key: "b", label: "Side B", prob: 0.5 }], 0)],
    why: [],
    stakeType,
    stakeAmount,
    groupId: groupId ?? null,
    createdAt: new Date(at.getTime() - 3_600_000),
  });
  const full = await db.bet.findUniqueOrThrow({ where: { id: bet.id }, include: { markets: { include: { outcomes: true } } } });
  const m = full.markets[0];
  await placePick(db, { userId: aId, outcomeId: m.outcomes.find((o) => o.key === "a")!.id, createdAt: new Date(at.getTime() - 3_000_000) });
  await placePick(db, { userId: bId, outcomeId: m.outcomes.find((o) => o.key === "b")!.id, createdAt: new Date(at.getTime() - 2_900_000) });
  await settleBet(db, { userId: aId, betId: bet.id, results: { [m.id]: winner }, at });
}

// Stakes chosen so their figures can't collide with the record (single digits) or dates (Nov 2-6).
const MONEY = 37.5;
const CENTS = 41;
const POINTS = 250;
const MEALS = 9;

beforeAll(async () => {
  aId = (await db.user.create({ data: { username: A, usernameKey: A.toLowerCase(), emoji: "" } })).id;
  bId = (await db.user.create({ data: { username: B, usernameKey: B.toLowerCase(), emoji: "" } })).id;
  const g = await db.group.create({ data: { name: `Secret Club ${tag}`, inviteCode: `sc${tag}`, emoji: "" } });
  await db.groupMember.createMany({ data: [{ groupId: g.id, userId: aId }, { groupId: g.id, userId: bId }] });
  await play("Loser pays $20 for dinner", "MONEY", MONEY, "a", 2);
  await play("Free throws, best of 20", "CENTS", CENTS, "b", 3);
  await play("Chess blitz, 3+2", "POINTS", POINTS, "a", 4);
  await play("Burrito in under 6 minutes", "MEALS", MEALS, "a", 5);
  await play("Secret club trivia night", "MONEY", MONEY, "a", 6, g.id);
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
});

/** Visible text only: markup attributes (sizes, hex colors) aren't content. */
const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");

/** Everything that must never reach a public share surface. */
function expectNoAmounts(raw: string) {
  const out = raw.startsWith("<") ? text(raw) : raw;
  expect(out).not.toMatch(/[$¢£€]/);
  expect(out).not.toMatch(/\bpts?\b|\bpoints?\b/i);
  expect(out).not.toMatch(/\bmeals?\b/i);
  expect(out).not.toMatch(/\d\s*IOU|IOU\s*[\d$]/i);
  expect(out).not.toMatch(/\bnet\b|winnings|balance|wallet|cash out/i);
  for (const n of [MONEY, CENTS, POINTS, MEALS, 37, 375]) expect(out).not.toMatch(new RegExp(`(^|[^\\d.])${String(n).replace(".", "\\.")}([^\\d]|$)`));
  expect(out).not.toMatch(/Secret Club|Secret club/);
}

describe("rivalry share surfaces carry no amounts", () => {
  it("loads the record from real settled bets with money, cents, points and meal stakes", async () => {
    const data = (await loadRivalryShare(db, A.toLowerCase(), B, "https://callit.app"))!;
    expect(data).not.toBeNull();
    expect(data.view).toMatchObject({ wins: 4, losses: 1, pushes: 0, settled: 5, leader: "a" });
    expect(data.view.headline).toBe(`${A} leads ${B} 4–1`);
    expect(data.view.streak).toEqual({ owner: "a", name: A, text: "W-3" });
    expect(data.view.link).toBe(`callit.app/vs/${A}/${B}`);
    // Transfers with real figures exist in the DB: the test is meaningful.
    const t = await db.transfer.findMany({ where: { OR: [{ fromId: aId }, { fromId: bId }] } });
    expect(t.length).toBeGreaterThan(0);
  });

  it("the view-model has no stake, net or transfer field", async () => {
    const { view } = (await loadRivalryShare(db, A, B, "https://callit.app"))!;
    expect(JSON.stringify(Object.keys(view))).not.toMatch(/stake|amount|net|transfer|iou/i);
    const strings: string[] = [];
    JSON.stringify(view, (k, x) => (typeof x === "string" && k !== "id" && k !== "key" && !x.startsWith("#") ? (strings.push(x), x) : x));
    expectNoAmounts(strings.join(" | "));
  });

  it("the public page markup (guest, member and participant) shows no amounts, group names or money titles", async () => {
    const { view } = (await loadRivalryShare(db, A, B, "https://callit.app"))!;
    for (const viewer of [{ kind: "guest" as const }, { kind: "member" as const }, { kind: "participant" as const, rivalryHref: `/rivals/${bId}`, shareUrl: `https://callit.app${view.path}` }]) {
      const html = renderToStaticMarkup(createElement(PublicRivalry, { v: view, viewer }));
      expectNoAmounts(html);
      expect(html).toContain(`${A} leads ${B} 4–1`);
      expect(html).not.toContain("Loser pays");
      expect(html).toContain("A side bet");
      expect(html).toContain("A group bet");
      expect(html).toContain("Chess blitz");
    }
  });

  it("every card size renders the record and no amounts", async () => {
    const { view } = (await loadRivalryShare(db, A, B, "https://callit.app"))!;
    for (const size of ["og", "square", "story"] as const) {
      const html = renderToStaticMarkup(rivalryCard(view, size));
      expectNoAmounts(html);
      expect(html).toContain(`${A} leads ${B} 4–1`);
      expect(html).toContain(`callit.app/vs/${A}/${B}`);
      expect(html).toContain("Run it back on Callit");
    }
  });

  it("never prints a loopback host", () => {
    expect(publicHost("http://localhost:3200")).toBeNull();
    expect(publicHost("http://127.0.0.1:3100")).toBeNull();
    expect(publicHost("https://www.callit.app")).toBe("callit.app");
    const v = rivalryShareView({ a: { id: "a", username: "Ana" }, b: { id: "b", username: "Bo" }, games: [], base: "http://localhost:3200" });
    expect(v.link).toBeNull();
    expect(renderToStaticMarkup(rivalryCard(v, "og"))).not.toMatch(/localhost|127\.0\.0\.1/);
  });

  it("an empty rivalry is a sensible 0–0 card", () => {
    const v = rivalryShareView({ a: { id: "a", username: "Ana" }, b: { id: "b", username: "Bo" }, games: [] });
    expect(v).toMatchObject({ wins: 0, losses: 0, settled: 0, leader: null, headline: "Ana vs Bo", streak: null, recent: [] });
    expect(renderToStaticMarkup(rivalryCard(v, "square"))).toContain("No results yet");
  });

  it("unknown usernames and self-rivalries resolve to nothing (404)", async () => {
    expect(await loadRivalryShare(db, A, "nobody-here-zz", null)).toBeNull();
    expect(await loadRivalryShare(db, A, A, null)).toBeNull();
    expect(await loadRivalryShare(db, "../etc", B, null)).toBeNull();
  });

  it("the card route and public page never touch stake data", () => {
    for (const f of ["app/vs/[a]/[b]/card/route.tsx", "app/vs/[a]/[b]/page.tsx", "lib/rivalry-card.tsx", "components/rivalry/PublicRivalry.tsx", "lib/rivalry-share.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/formatStake|stakeAmount|stakeType|transfer\.|\.net\b/);
    }
  });
});
