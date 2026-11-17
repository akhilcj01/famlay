import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { setUserChance } from "@/lib/voice/price";
import { withSuggestions } from "@/lib/voice/suggest";

/**
 * createVoiceBetAction (app/new/voice-actions.ts) against the test DB: a voice-built parse posts
 * through the same createBet as every other bet, with the chance the user chose per side.
 */
const viewer = vi.hoisted(() => ({ current: null as null | { id: string; username: string; email: null; isDemo: boolean; createdAt: Date } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => viewer.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

const { createVoiceBetAction } = await import("@/app/new/voice-actions");

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `va${Date.now().toString(36)}`;
const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
let n = 0;
async function signIn() {
  const name = `${tag}${n++}`;
  const u = await db.user.create({ data: { username: name, usernameKey: name, email: `${name}@voice.test` } });
  viewer.current = { id: u.id, username: u.username, email: null, isDemo: false, createdAt: u.createdAt };
  return u;
}
const load = (slug: string) => db.bet.findUniqueOrThrow({ where: { slug }, include: { markets: { orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" } } } } } });

afterEach(() => {
  viewer.current = null;
});
afterAll(async () => {
  await db.$disconnect();
});

describe("createVoiceBetAction", () => {
  it("needs a session", async () => {
    const parse = parseVoiceBet("Me vs TJ, game to 11", CTX);
    expect(await createVoiceBetAction({ parse })).toEqual({ error: "Sign in first" });
  });

  it("posts the parse with the Laplace + modifier chances and returns the slug", async () => {
    const user = await signIn();
    const text = "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot";
    const r = await createVoiceBetAction({ parse: parseVoiceBet(text, CTX), text });
    expect(r.error).toBeUndefined();
    expect(r.slug).toMatch(/^[A-Za-z0-9_-]{4,}$/);
    const bet = await load(r.slug!);
    expect(bet.creatorId).toBe(user.id);
    expect(bet.title).toBe("AJ vs TJ, pickup basketball");
    expect(bet.template).toBe("ANY");
    expect(bet.prompt).toBe(text);
    expect(bet.category).toBe("sports");
    expect([bet.stakeType, bet.stakeAmount, bet.settleMode, bet.groupId]).toEqual(["POINTS", 100, "CREATOR", null]);
    expect(bet.markets).toHaveLength(1);
    const [aj, tj] = bet.markets[0].outcomes;
    expect([aj.label, tj.label]).toEqual(["AJ", "TJ"]);
    expect(aj.prob).toBeCloseTo(0.65, 6);
    expect(tj.prob).toBeCloseTo(0.35, 6);
    expect([aj.odds, tj.odds]).toEqual([-186, 186]);
    expect(bet.markets[0].oddsSource).toBe("math");
  });

  it("carries the slider's chance, the selected lines only, the stake and the settle mode", async () => {
    const user = await signIn();
    const parse = setUserChance(parseVoiceBet("Me vs TJ in FC 26, I won 6 of 8, over 3.5 goals", CTX), 0.6);
    const ml = parse.lines.findIndex((l) => l.market_type === "moneyline");
    const r = await createVoiceBetAction({ parse, selectedLines: [ml], stakeType: "MEALS", stakeAmount: 2, settleMode: "VOTE", groupId: null, text: "said" });
    expect(r.error).toBeUndefined();
    const bet = await load(r.slug!);
    expect(bet.markets.map((m) => m.label)).toEqual(["Winner"]);
    expect(bet.markets[0].outcomes.map((o) => Number(o.prob.toFixed(6)))).toEqual([0.6, 0.4]);
    expect(bet.markets[0].oddsSource).toBe("user");
    expect(bet.markets[0].setById).toBe(user.id);
    expect([bet.stakeType, bet.stakeAmount, bet.settleMode]).toEqual(["MEALS", 2, "VOTE"]);
  });

  it("a long description (5000+ characters) sends: the prompt is its first 280, all of it is kept as context", async () => {
    await signIn();
    const said = "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh. Team RN is Rohan and Nihal, team RH is Roshan and Hitesh. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina. ";
    const text = (said + "Rohan has played about 200 games and won 120, and he likes to press high and counter. ".repeat(70)).trim();
    expect(text.length).toBeGreaterThan(5000);
    const parse = withSuggestions(parseVoiceBet(text, { me: "Rohan", friends: [] }));
    expect(parse.sides.map((s) => s.label)).toEqual(["Team RN", "Team RH"]);
    const r = await createVoiceBetAction({ parse, text, selectedLines: [0, 1, 2], parlay: true, parlayPicks: { "0": 1, "1": 0, "2": 0 } });
    expect(r.error).toBeUndefined();
    const bet = await load(r.slug!);
    expect(bet.prompt).toBe(text.slice(0, 280));
    expect(bet.context).toBe(text);
    expect(bet.title).toBe("Team RN vs Team RH, fifa");
    expect(bet.markets.map((m) => m.label)).toEqual([expect.stringMatching(/^Parlay: /), "Winner", "Total goals", "Goal handicap"]);
    expect(bet.markets[1].outcomes.map((o) => o.label)).toEqual(["Team RN (Argentina)", "Team RH (Colombia)"]);
    // The parlay backs Team RH on the winner line, as picked.
    expect(bet.markets[0].outcomes[0].prob).toBeCloseTo(parse.lines[0].sides[1].chance * parse.lines[1].sides[0].chance * parse.lines[2].sides[0].chance, 4);
  });

  it("the questions and replies are stored with the text as the bet's context, and the parlay rides on the chosen legs", async () => {
    await signIn();
    const text = "Me vs TJ in FC 26, I won 6 of 8";
    const parse = withSuggestions(parseVoiceBet(text, CTX));
    const exchange = [
      { question: "Have you two played since the update, and who won?", answer: "Twice, we split them" },
      { question: "Is either of you out of practice?", answer: null },
    ];
    const r = await createVoiceBetAction({ parse, text, exchange, parlay: true, parlayLegs: [0, 1] });
    expect(r.error).toBeUndefined();
    const bet = await load(r.slug!);
    expect(bet.prompt).toBe(text);
    expect(bet.context).toBe(`${text}\n\nQ: Have you two played since the update, and who won?\nA: Twice, we split them\nQ: Is either of you out of practice?\nA: (skipped)`);
    expect(bet.markets).toHaveLength(parse.lines.length + 1);
    expect(bet.markets[0].outcomes[0].prob).toBeCloseTo(parse.lines[0].sides[0].chance * parse.lines[1].sides[0].chance, 5);
  });

  it("a parlay posts the combined market at the product of its legs", async () => {
    await signIn();
    const parse = parseVoiceBet("Me vs TJ in FC 26, I won 6 of 8, over 3.5 goals", CTX);
    const r = await createVoiceBetAction({ parse, parlay: true });
    const bet = await load(r.slug!);
    expect(bet.markets).toHaveLength(3);
    expect(bet.markets[0].label.startsWith("Parlay: ")).toBe(true);
    expect(bet.markets[0].outcomes[0].prob).toBeCloseTo(0.35, 6); // 0.5 * 0.7
  });

  it("does not post a refusal, a forged refusal, or a parse with no sides", async () => {
    await signIn();
    const before = await db.bet.count();
    const refused = parseVoiceBet("Place $200 on the Chiefs at DraftKings for me", CTX);
    expect((await createVoiceBetAction({ parse: refused })).error).toBeTruthy();
    const forged = parseVoiceBet("Me vs TJ, game to 11", CTX);
    expect((await createVoiceBetAction({ parse: forged, text: "Place $200 on the Chiefs at DraftKings for me" })).error).toBeTruthy();
    expect(await createVoiceBetAction({ parse: parseVoiceBet("First to 11 tonight", CTX) })).toEqual({ error: "Who is playing in the game to 11?" });
    expect((await createVoiceBetAction({ parse: { ...forged, lines: "nope" } as never })).error).toBeTruthy();
    expect((await createVoiceBetAction({ parse: forged, groupId: "not-a-group-of-mine" })).error).toBe("You're not in that group");
    expect(await db.bet.count()).toBe(before);
  });
});
