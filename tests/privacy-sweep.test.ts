import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import webpush from "web-push";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { APP } from "@/lib/config";
import { ensureShareToken } from "@/lib/invite";
import { ensureRivalryLink, newRivalryToken } from "@/lib/rivalry-link";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { PUBLIC_SURFACES, type PublicSurface, type SurfaceFixtures, type ViewerKind } from "@/lib/public-surfaces";
import { formatStake } from "@/lib/stakes";

/**
 * Privacy sweep over every public / share surface in lib/public-surfaces.ts.
 *
 * Seeds settled bets with a money stake (37.13), a meals stake (4 meals) and a custom stake (free
 * text, CUSTOM_LABEL), open money and custom bets with locked picks, and the Pick.net values and IOU
 * transfers settling creates. Then, for every surface
 * and every viewer it lists (logged out, a signed-in non-participant, a group member who is on none of
 * the group's money / meals bets, the share's subject):
 *
 *  1. data: the surface's in-process loader / OG text inputs (always; PNG bytes can't be grepped).
 *  2. server: a real `next start` of a fresh `next build` on port 3440, fetching the HTML, the RSC
 *     flight payload (`RSC: 1`) and JSON / event-stream bodies.
 *
 * Fails on any "$", formatted stake string ("$37.13", "4 meals", "1 favor", "+$49.50"), raw stakeAmount /
 * Pick.net / Transfer.amount value, a non-null amount key in a payload, or a custom stake's text
 * (whole, or its distinctive words, in any casing; as a value or under a "stakeLabel" key).
 *
 * PRIVACY_SWEEP_SERVER=0 skips part 2 (no build); PRIVACY_SWEEP_SKIP_BUILD=1 reuses the current .next.
 */
const ROOT = join(__dirname, "..");
const PORT = Number(process.env.PRIVACY_SWEEP_PORT ?? 3440);
const BASE = `http://127.0.0.1:${PORT}`;
const SERVER = process.env.PRIVACY_SWEEP_SERVER !== "0";
const MONEY = 37.13;
const MEALS = 4;
/**
 * The custom stake's text. Stake information: only the people on the bet may read it. The words are
 * made up so that no title, name or piece of UI copy can contain them by accident.
 */
const CUSTOM_LABEL = "Loser regrouts the quokka zeppelin";
const CUSTOM_WORDS = ["regrouts", "quokka", "zeppelin"];

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `ps${Date.now().toString(36)}`;
const mkUser = (suffix: string) => {
  const name = `${tag}${suffix}`;
  return db.user.create({ data: { username: name, usernameKey: name.toLowerCase(), emoji: "x", email: `${name}@sweep.test` } });
};
const input: AnyInput = { template: "ANY", prompt: "privacy sweep", participants: ["Lefty", "Righty"], category: "sports" };
const market = () => buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Lefty", prob: 0.3 }, { key: "b", label: "Righty", prob: 0.7 }], 0);

// ---------------------------------------------------------------------------------------------
// What counts as a leak
// ---------------------------------------------------------------------------------------------

/** Formatted stake strings: any "N meal(s)", cents. "$" is checked separately (and context-aware for RSC). */
const STAKE_TEXT = /\d\s*meals?\b|\d\s*favors?\b|\d\s*¢/i;
/** Payload keys that carry an amount. A null value (e.g. `myNet: null` for outsiders) is fine. */
const AMOUNT_KEY = /"(stakeAmount|stakeLabel|stakeText|stake|net|netByStake|netByBet|myNet|amount|payout|toWin|risk)"\s*:\s*(?!null\b|"\$undefined"|\{\}|\[\])/g;

type Needles = { strings: string[] };
let needles: Needles = { strings: [] };

/** Every amount the seed produced, as raw numbers (only decimal ones: "4" is everywhere) and formatted. */
async function buildNeedles(betIds: string[]): Promise<Needles> {
  const bets = await db.bet.findMany({ where: { id: { in: betIds } }, select: { stakeType: true, stakeAmount: true, stakeLabel: true } });
  const picks = await db.pick.findMany({ where: { betId: { in: betIds } }, select: { userId: true, stake: true, net: true, bet: { select: { stakeType: true } } } });
  // Per-person settled totals by stake type: what a profile's "Net by stake" or a Wrapped outro would show.
  const totals = new Map<string, [number, string]>();
  for (const p of picks) {
    const k = `${p.userId}:${p.bet.stakeType}`;
    totals.set(k, [(totals.get(k)?.[0] ?? 0) + p.net, p.bet.stakeType]);
  }
  const transfers = await db.transfer.findMany({ where: { betId: { in: betIds } }, select: { amount: true, stakeType: true } });
  const vals: [number, string][] = [
    ...bets.map((b) => [b.stakeAmount, b.stakeType] as [number, string]),
    ...picks.flatMap((p) => [[p.stake, p.bet.stakeType], [p.net, p.bet.stakeType]] as [number, string][]),
    ...transfers.map((t) => [t.amount, t.stakeType] as [number, string]),
    ...totals.values(),
  ].filter(([v]) => v !== 0);
  // Custom stake text as stored (the words are also matched case-insensitively in scanCommon).
  const out = new Set<string>(bets.map((b) => b.stakeLabel).filter((l): l is string => !!l));
  for (const [v, t] of vals) {
    const a = Math.abs(v);
    out.add(formatStake(a, t));
    out.add(formatStake(v, t, true));
    if (!Number.isInteger(Math.round(a * 100) / 100)) {
      out.add(String(Math.round(a * 100) / 100));
      out.add(a.toFixed(2));
    }
  }
  return { strings: [...out].filter((s) => s.length >= 3) };
}

const snip = (s: string, i: number) => JSON.stringify(s.slice(Math.max(0, i - 50), i + 50));

function scanCommon(where: string, text: string, out: string[]) {
  for (const n of needles.strings) {
    const i = text.indexOf(n);
    if (i >= 0) out.push(`${where}: amount ${JSON.stringify(n)} near ${snip(text, i)}`);
  }
  const m = STAKE_TEXT.exec(text);
  if (m) out.push(`${where}: stake text ${JSON.stringify(m[0])} near ${snip(text, m.index)}`);
  // A custom stake's text, however it was cased, cut or wrapped: any one of its words is a leak.
  const lower = text.toLowerCase();
  for (const w of CUSTOM_WORDS) {
    const i = lower.indexOf(w);
    if (i >= 0) out.push(`${where}: custom stake text ${JSON.stringify(w)} near ${snip(text, i)}`);
  }
  for (const k of text.matchAll(AMOUNT_KEY)) out.push(`${where}: amount key ${k[0]} near ${snip(text, k.index)}`);
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&#39;": "'", "&#36;": "$", "&#x24;": "$", "&dollar;": "$" };
const decode = (s: string) => s.replace(/&(?:amp|lt|gt|quot|dollar|#x27|#39|#36|#x24);/g, (e) => ENTITIES[e] ?? e);

/** Drop flight reference strings ("$L1", "$@1", "$undefined"); a literal "$…" string is escaped "$$…" and stays. */
const dropRefs = (s: string) => s.replace(/"\$(?!\$)(?:[^"\\$]|\\.)*"/g, '""');

/** HTML: amounts anywhere (inline flight included); "$" in visible text and attribute values (meta tags, aria-labels). */
function scanHtml(where: string, html: string): string[] {
  const out: string[] = [];
  scanCommon(`${where} [html]`, decode(html), out);
  const markup = html.replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<style\b[\s\S]*?<\/style>/gi, " ");
  const text = decode(markup.replace(/<[^>]*>/g, " "));
  const attrs = [...markup.matchAll(/<[^>]+>/g)].flatMap((t) => [...t[0].matchAll(/=\s*"([^"]*)"/g)].map((a) => decode(a[1])))
    .filter((a) => !/^\$ACTION_/.test(a)) // React server-action form fields: name="$ACTION_ID_…"
    .join(" | ");
  // Server-action forms carry flight-encoded bound args in hidden inputs ({"bound":"$@1"}): same reference rule as RSC.
  const attrText = dropRefs(attrs);
  for (const [k, s] of [["text", text], ["attr", attrText]] as const) {
    const i = s.indexOf("$");
    if (i >= 0) out.push(`${where} [html ${k}]: "$" near ${snip(s, i)}`);
  }
  return out;
}

/**
 * RSC flight: "$" opens a reference ("$L1", "$undefined", "$Sreact.fragment"), so a string that
 * starts with a single "$" is protocol; a literal "$..." string is escaped as "$$...". Any "$" left
 * after dropping reference strings is text (including raw "T" text rows).
 */
function scanRsc(where: string, rsc: string): string[] {
  const out: string[] = [];
  scanCommon(`${where} [rsc]`, rsc, out);
  const scrubbed = dropRefs(rsc);
  const i = scrubbed.indexOf("$");
  if (i >= 0) out.push(`${where} [rsc]: "$" near ${snip(scrubbed, i)}`);
  return out;
}

function scanText(where: string, body: string): string[] {
  const out: string[] = [];
  scanCommon(where, body, out);
  const i = body.indexOf("$");
  if (i >= 0) out.push(`${where}: "$" near ${snip(body, i)}`);
  return out;
}

/** Loader output: the same checks on its JSON (Maps as entries; Dates as ISO). */
function scanData(where: string, data: unknown): string[] {
  const json = JSON.stringify(data, (_k, v) => (v instanceof Map ? [...v.entries()] : typeof v === "bigint" ? String(v) : v));
  return scanText(`${where} [data]`, json ?? "null");
}

/** The element that carries `attr` (e.g. data-surface="leaderboard"), start tag to matching end tag. */
function sliceElement(html: string, attr: string): string | null {
  const at = html.indexOf(attr);
  if (at < 0) return null;
  const start = html.lastIndexOf("<", at);
  const tag = /^<([a-zA-Z][\w-]*)/.exec(html.slice(start))?.[1];
  if (!tag) return null;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, re.lastIndex);
  }
  return html.slice(start);
}

/** The JSON value of the first `"key":` in a flight payload (a client component's prop), bracket-matched. */
function sliceJsonValue(text: string, key: string): string | null {
  const at = text.indexOf(`"${key}":`);
  if (at < 0) return null;
  const start = at + key.length + 3;
  const open = text[start];
  if (open !== "[" && open !== "{") return text.slice(start, text.indexOf(",", start));
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return text.slice(start);
}

// ---------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------

let f: SurfaceFixtures;
const cookies: Partial<Record<ViewerKind, string>> = {};

async function session(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.session.create({ data: { tokenHash: createHash("sha256").update(token).digest("hex"), userId, expiresAt: new Date(Date.now() + 86400_000) } });
  return `${APP.sessionCookie}=${token}`;
}

async function seed(): Promise<SurfaceFixtures> {
  const owner = await mkUser("own");
  const rival = await mkUser("riv");
  const visitor = await mkUser("vis");
  const member = await mkUser("mem");
  const group = await db.group.create({
    data: { name: "Sweep crew", inviteCode: `${tag}inv`, members: { create: [{ userId: owner.id }, { userId: rival.id }, { userId: member.id }] } },
  });

  const bet = async (stakeType: "MONEY" | "MEALS" | "CUSTOM", stakeAmount: number, groupId: string | null, settle: boolean, creatorId = rival.id) => {
    const b = await createBet(db, { creatorId, title: "Lefty vs Righty", input, groupId, markets: [market()], why: [], stakeType, stakeAmount, ...(stakeType === "CUSTOM" ? { stakeLabel: CUSTOM_LABEL } : {}) });
    const [oa, ob] = b.markets[0].outcomes;
    await placePick(db, { userId: owner.id, outcomeId: oa.id });
    await placePick(db, { userId: rival.id, outcomeId: ob.id });
    if (settle) await settleBet(db, { userId: creatorId, betId: b.id, results: { [b.markets[0].id]: "a" } });
    return { id: b.id, slug: b.slug, shareToken: await ensureShareToken(db, b.id) };
  };
  const groupMoney = await bet("MONEY", MONEY, group.id, true);
  const groupMeals = await bet("MEALS", MEALS, group.id, true);
  const loneMoney = await bet("MONEY", MONEY, null, true);
  const openMoney = await bet("MONEY", MONEY, null, false);
  // The member organizes and settles this one ("Lefty vs Righty"), with no pick: a referee, not a side.
  const refMoney = await bet("MONEY", MONEY, group.id, true, member.id);
  // Custom stakes: settled in the group (owner wins, the rival owes the thing), open with locked picks,
  // and one the member only referees. The label must reach none of the sweep's viewers.
  const groupCustom = await bet("CUSTOM", 1, group.id, true);
  const openCustom = await bet("CUSTOM", 1, null, false);
  const refCustom = await bet("CUSTOM", 1, group.id, true, member.id);

  // The visitor knows the owner through a points bet, so the owner's non-group activity reaches their feed.
  const pts = await createBet(db, { creatorId: owner.id, title: "Points side bet", input, groupId: null, markets: [market()], why: [], stakeType: "POINTS", stakeAmount: 100 });
  await placePick(db, { userId: visitor.id, outcomeId: pts.markets[0].outcomes[1].id });

  // Rivalry links: a live one from the owner to the rival (who lost the money and meals bets to them),
  // and a revoked one, which must 404 on the page and the card.
  const rivalryLink = { token: await ensureRivalryLink(db, owner.id, rival.id), revokedToken: newRivalryToken() };
  await db.rivalryShare.create({ data: { token: rivalryLink.revokedToken, ownerId: rival.id, friendId: owner.id, revokedAt: new Date(), revokedById: rival.id } });

  // The member's only bet: an open bragging-rights bet in the group against the rival. They're in the
  // group's feed, board and pages, and on none of its money / meals bets.
  const gp = await createBet(db, { creatorId: member.id, title: "Group points bet", input, groupId: group.id, markets: [market()], why: [], stakeType: "POINTS", stakeAmount: 100 });
  await placePick(db, { userId: rival.id, outcomeId: gp.markets[0].outcomes[0].id });
  await placePick(db, { userId: member.id, outcomeId: gp.markets[0].outcomes[1].id });

  return {
    rivalryLink,
    groupMoney,
    groupMeals,
    loneMoney,
    openMoney,
    refMoney,
    groupCustom,
    openCustom,
    refCustom,
    owner: { id: owner.id, username: owner.username },
    visitor: { id: visitor.id, username: visitor.username },
    member: { id: member.id, username: member.username },
    group: { id: group.id, inviteCode: group.inviteCode },
  };
}

// ---------------------------------------------------------------------------------------------
// Server: a real production build, started for this file only
// ---------------------------------------------------------------------------------------------

let server: ChildProcess | null = null;
let serverLog = "";

const vapid = webpush.generateVAPIDKeys();

function serverEnv(): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env };
  for (const k of ["CI", "VERCEL", "CALLIT_DEPLOY", "NODE_ENV", "VITEST", "VITEST_POOL_ID", "VITEST_WORKER_ID", "TEST"]) delete e[k];
  return {
    ...e,
    // Absolute: the server's cwd is the repo root, the test client's relative URL resolves from prisma/.
    DATABASE_URL: `file:${join(ROOT, "prisma/test.db")}`,
    OPENAI_API_KEY: "", // set-but-empty wins over .env / .env.local: no live model calls
    // Throwaway VAPID pair and cron secret, so nothing from .env.local is used (the test DB has no push subscriptions).
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    CRON_SECRET: randomBytes(24).toString("base64url"),
    NEXT_PUBLIC_APP_URL: BASE,
    CALLIT_LOCAL_PROD: "1",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}

async function startServer() {
  const next = join(ROOT, "node_modules/.bin/next");
  if (process.env.PRIVACY_SWEEP_SKIP_BUILD !== "1" || !existsSync(join(ROOT, ".next/BUILD_ID"))) {
    const b = spawnSync(next, ["build"], { cwd: ROOT, env: serverEnv(), encoding: "utf8", maxBuffer: 64 << 20 });
    if (b.status !== 0) throw new Error(`next build failed:\n${(b.stdout ?? "").slice(-3000)}\n${(b.stderr ?? "").slice(-3000)}`);
  }
  server = spawn(next, ["start", "-p", String(PORT), "-H", "127.0.0.1"], { cwd: ROOT, env: serverEnv(), stdio: ["ignore", "pipe", "pipe"] });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (server.exitCode != null) throw new Error(`next start exited (${server.exitCode}):\n${serverLog.slice(-3000)}`);
    try {
      const r = await fetch(`${BASE}/robots.txt`);
      if (r.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`next start did not answer on ${BASE}:\n${serverLog.slice(-3000)}`);
}

async function get(path: string, viewer: ViewerKind, headers: Record<string, string> = {}) {
  const r = await fetch(`${BASE}${path}`, { headers: { ...headers, ...(cookies[viewer] ? { cookie: cookies[viewer]! } : {}) }, redirect: "follow" });
  return { status: r.status, type: r.headers.get("content-type") ?? "", url: r.url, res: r };
}

/** First event of an SSE stream (the `hello`), then hang up. */
async function firstEvent(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  let buf = "";
  const dec = new TextDecoder();
  const stop = Date.now() + 5000;
  while (!buf.includes("\n\n") && Date.now() < stop) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return buf;
}

// ---------------------------------------------------------------------------------------------

beforeAll(async () => {
  f = await seed();
  needles = await buildNeedles([f.groupMoney.id, f.groupMeals.id, f.loneMoney.id, f.openMoney.id, f.refMoney.id, f.groupCustom.id, f.openCustom.id, f.refCustom.id]);
  cookies.visitor = await session(f.visitor.id);
  cookies.owner = await session(f.owner.id);
  cookies.member = await session(f.member.id);
  if (SERVER) await startServer();
}, 300_000);

afterAll(async () => {
  if (server && server.exitCode == null) {
    server.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 300));
    if (server.exitCode == null) server.kill("SIGKILL");
  }
  await db.$disconnect();
});

describe("privacy sweep: fixtures", () => {
  it("the member is in the group but on none of its money / meals bets", async () => {
    const ids = [f.groupMoney.id, f.groupMeals.id];
    expect(await db.groupMember.count({ where: { groupId: f.group.id, userId: f.member.id } })).toBe(1);
    expect(await db.bet.count({ where: { id: { in: ids }, groupId: f.group.id } })).toBe(2);
    expect(await db.bet.count({ where: { id: { in: ids }, creatorId: f.member.id } })).toBe(0);
    expect(await db.pick.count({ where: { betId: { in: ids }, userId: f.member.id } })).toBe(0);
  });

  it("the member created and settled refMoney without being a side of it (referee)", async () => {
    const b = await db.bet.findUniqueOrThrow({ where: { id: f.refMoney.id }, select: { creatorId: true, status: true, groupId: true, input: true, stakeType: true } });
    expect(b).toMatchObject({ creatorId: f.member.id, status: "SETTLED", groupId: f.group.id, stakeType: "MONEY" });
    expect(await db.pick.count({ where: { betId: f.refMoney.id, userId: f.member.id } })).toBe(0);
    expect(b.input).not.toContain(f.member.username);
    expect(await db.transfer.count({ where: { betId: f.refMoney.id } })).toBeGreaterThan(0);
  });

  it("the custom-stake bets carry the label, IOUs for it, and the member is on none of their sides", async () => {
    const ids = [f.groupCustom.id, f.openCustom.id, f.refCustom.id];
    const rows = await db.bet.findMany({ where: { id: { in: ids } }, select: { id: true, stakeType: true, stakeAmount: true, stakeLabel: true, status: true } });
    expect(rows).toHaveLength(3);
    for (const b of rows) expect(b).toMatchObject({ stakeType: "CUSTOM", stakeAmount: 1, stakeLabel: CUSTOM_LABEL });
    expect(rows.find((b) => b.id === f.openCustom.id)!.status).toBe("OPEN");
    expect(await db.transfer.count({ where: { betId: f.groupCustom.id, stakeType: "CUSTOM", amount: 1 } })).toBe(1);
    expect(await db.transfer.count({ where: { betId: f.refCustom.id, stakeType: "CUSTOM", amount: 1 } })).toBe(1);
    expect(await db.pick.count({ where: { betId: { in: ids }, userId: { in: [f.member.id, f.visitor.id] } } })).toBe(0);
    expect((await db.bet.findUniqueOrThrow({ where: { id: f.refCustom.id }, select: { creatorId: true } })).creatorId).toBe(f.member.id);
    // Stored feed text never names the thing, for anyone.
    const feed = await db.activity.findMany({ where: { betId: { in: ids } }, select: { text: true } });
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.filter((a) => CUSTOM_WORDS.some((w) => a.text.toLowerCase().includes(w)))).toEqual([]);
  });

  it("seeded real money and meals amounts, and a custom stake's text, to leak", () => {
    expect(needles.strings).toEqual(expect.arrayContaining(["$37.13", "37.13", "4 meals", "1 favor", CUSTOM_LABEL]));
    expect(needles.strings.some((s) => s.startsWith("+$"))).toBe(true); // a settled Pick.net
  });

  it("every share route in the app is in lib/public-surfaces.ts", async () => {
    const SHARE_ROOTS = ["b", "u", "wrapped", "join", "rivals", "groups", "api/og", "feed", "r"];
    const found: string[] = [];
    const walk = async (dir: string) => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (/^(page|route)\.tsx?$|^opengraph-image\.tsx$/.test(e.name)) found.push(`/${relative(join(ROOT, "app"), dir)}`.replace(/\/$/, "") || "/");
      }
    };
    await walk(join(ROOT, "app"));
    const listed = new Set(PUBLIC_SURFACES.map((s) => s.route.replace(/\?.*$/, "").replace(/\/opengraph-image$/, "") || "/"));
    const share = found.filter((r) => SHARE_ROOTS.some((root) => r === `/${root}` || r.startsWith(`/${root}/`)) && r !== "/groups" && r !== "/rivals");
    expect(share.filter((r) => !listed.has(r))).toEqual([]);
  });
});

const cases = PUBLIC_SURFACES.flatMap((s) => s.viewers.map((v) => [s, v] as [PublicSurface, ViewerKind]));

describe("privacy sweep: data behind each surface (loaders, OG card text)", () => {
  it.each(cases.filter(([s]) => s.data).map(([s, v]) => [`${s.id} as ${v}`, s, v] as const))("%s", async (_name, s, v) => {
    const data = await s.data!(f, v);
    expect(scanData(`${s.route} as ${v}`, data)).toEqual([]);
  });
});

describe.skipIf(!SERVER)(`privacy sweep: next start on :${PORT} (HTML, RSC, JSON)`, () => {
  it.each(cases.map(([s, v]) => [`${s.id} as ${v}`, s, v] as const))("%s", async (_name, s, v) => {
    const leaks: string[] = [];
    for (const url of s.urls(f)) {
      const where = `${url} as ${v}`;
      const page = await get(url, v);
      expect(page.status, `${where}: ${serverLog.slice(-1500)}`).toBeLessThan(500);
      if (s.kind === "image") {
        expect(page.type, where).toMatch(/^image\//);
        await page.res.arrayBuffer();
        continue;
      }
      if (s.kind === "sse") {
        leaks.push(...scanText(`${where} [sse]`, page.type.includes("event-stream") ? await firstEvent(page.res) : await page.res.text()));
        continue;
      }
      if (s.kind === "json") {
        leaks.push(...scanText(`${where} [json]`, await page.res.text()));
        continue;
      }
      const html = await page.res.text();
      const marker = s.marker?.(f, v);
      if (marker) expect(html, `${where}: expected ${JSON.stringify(marker)} (status ${page.status}, landed on ${page.url})`).toContain(marker);
      const region = s.region?.viewers.includes(v) ? s.region : null;
      const part = region ? sliceElement(html, region.html) : html;
      expect(part, `${where}: region ${region?.html} missing (landed on ${page.url})`).not.toBeNull();
      leaks.push(...scanHtml(region ? `${where} {${region.html}}` : where, part!));
      if (region && !region.rsc) continue;
      const flight = await get(url, v, { RSC: "1" });
      expect(flight.status, where).toBeLessThan(500);
      const rsc = await flight.res.text();
      expect(flight.type, `${where}: RSC content-type`).toContain("text/x-component");
      const rscPart = region?.rsc ? sliceJsonValue(rsc, region.rsc) : rsc;
      expect(rscPart, `${where}: RSC prop ${region?.rsc} missing`).not.toBeNull();
      leaks.push(...scanRsc(region?.rsc ? `${where} {${region.rsc}}` : where, rscPart!));
    }
    expect(leaks).toEqual([]);
  });

  it("a revoked rivalry link 404s on the page and every card", async () => {
    for (const path of [`/r/${f.rivalryLink.revokedToken}`, ...["og", "square", "story"].map((s) => `/r/${f.rivalryLink.revokedToken}/card?size=${s}`)]) {
      for (const v of ["anon", "owner"] as const) {
        const r = await get(path, v);
        expect(r.status, `${path} as ${v}`).toBe(404);
        const body = await r.res.text();
        expect(body, `${path} as ${v}`).not.toContain("data-public-rivalry");
        expect(r.type, `${path} as ${v}`).not.toMatch(/^image\//);
      }
    }
  });
});
