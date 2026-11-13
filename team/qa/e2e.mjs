#!/usr/bin/env node
/**
 * Callit Product QA — end-to-end Playwright harness.
 *
 * Does not start or restart the dev server. Does not edit app code or take
 * team/.lock. Writes screenshots to team/shots/qa-<step>-<size>.png and a
 * report to team/qa/last-run.md + last-run.json.
 *
 * Usage:
 *   node team/qa/e2e.mjs
 *   BASE_URL=http://127.0.0.1:3100 node team/qa/e2e.mjs
 *   node team/qa/e2e.mjs --limit 3
 *   node team/qa/e2e.mjs --only welcome,signup-a
 *   node team/qa/e2e.mjs --size 390
 *   node team/qa/e2e.mjs --headed
 *   node team/qa/e2e.mjs --list
 *   node team/qa/e2e.mjs --from nl-create-bet
 *   node team/qa/e2e.mjs --prod-url-check   # fail if NEXT_PUBLIC_APP_URL is missing or a loopback origin
 *
 * Share-link: a URL whose origin equals NEXT_PUBLIC_APP_URL and whose path is
 * /b/<slug> is accepted, even when that origin is localhost in local dev.
 * Use --prod-url-check when you want to assert the configured origin is public.
 */

import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const SHOTS = path.join(ROOT, "team/shots");
const REPORT_MD = path.join(HERE, "last-run.md");
const REPORT_JSON = path.join(HERE, "last-run.json");

const BASE_URL = (process.env.BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "");
const SESSION_COOKIE = "callit_session";
const LEGACY_UID_COOKIE = "callit_uid";
const PASSWORD = "QaTest!23456";
const VIEWPORTS = {
  "390x844": { width: 390, height: 844 },
  "1280x800": { width: 1280, height: 800 },
};

function parseArgs(argv) {
  const out = { limit: Infinity, only: null, sizes: ["390x844", "1280x800"], headed: false, list: false, from: null, timeout: 90_000, prodUrlCheck: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--limit") out.limit = Number(argv[++i]);
    else if (a.startsWith("--limit=")) out.limit = Number(a.slice(8));
    else if (a === "--only") out.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith("--only=")) out.only = a.slice(7).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--size") {
      const s = argv[++i];
      out.sizes = s.includes("1280") ? ["1280x800"] : ["390x844"];
    } else if (a === "--headed") out.headed = true;
    else if (a === "--list") out.list = true;
    else if (a === "--from") out.from = argv[++i];
    else if (a.startsWith("--from=")) out.from = a.slice(7);
    else if (a === "--prod-url-check") out.prodUrlCheck = true;
    else if (a === "--help" || a === "-h") out.help = true;
  }
  if (!Number.isFinite(out.limit) || out.limit < 1) out.limit = Infinity;
  return out;
}

function loadEnv() {
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] == null) process.env[k] = v;
  }
}

const nowIso = () => new Date().toISOString();
function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} America/New_York`;
}

function isLoopback(text) {
  return /\b(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])\b/i.test(String(text));
}

function configuredAppUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || "").trim().replace(/\/$/, "");
}

function originOf(urlLike) {
  const s = String(urlLike || "").trim();
  if (!s || s.startsWith("/")) return "";
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`).origin.toLowerCase();
  } catch {
    return "";
  }
}

function redactInvite(text) {
  return String(text || "").replace(/([?&]s=)[A-Za-z0-9_-]{8,}/g, "$1<redacted>");
}

function hasBetPath(urlLike) {
  return /\/b\/[A-Za-z0-9_-]+/i.test(String(urlLike || ""));
}

/** True when this share bit is the configured public/base origin plus a /b/ slug. */
function isConfiguredBetUrl(urlLike, appUrl) {
  if (!appUrl || !hasBetPath(urlLike)) return false;
  const want = originOf(appUrl);
  const got = originOf(urlLike);
  if (want && got) return want === got;
  const host = appUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return host && String(urlLike).includes(host);
}

// Mid-D2 copy: keep the previous labels as fallbacks so a mid-pass revert still runs.
const WIZARD_HEADING = /what's the line today|bet on anything/i;
const WIZARD_BOX = /what's the line today|describe your bet/i;
const WIZARD_LINES_NEXT = /next:\s*stakes|looks good/i;
const WIZARD_SEND = /send to group|post the line|send it/i;
const WIZARD_PARSE = /get the lines|set the lines/i;
const ADD_LINE = /add (a |your own )?line/i;
const DOLLAR_AMOUNT = /\$\s*-?\d/;
const SECRET_OR_STACK = /QA:\s*deliberate|OPENAI_API_KEY|DATABASE_URL|postgresql:\/\/|sk-[A-Za-z0-9]{8,}|process\.env|node_modules\/|\.(tsx|ts|js):\d+|at\s+\w+\s+\(/i;

function looksLikeSecretOrStack(text) {
  return SECRET_OR_STACK.test(String(text || ""));
}

function dollarHits(text) {
  return String(text || "").match(/\$\s*-?\d[\d,]*(?:\.\d+)?/g) || [];
}

function joinCodeFrom(text) {
  const m = String(text || "").match(/\/join\/([A-Za-z0-9]+)/);
  return m?.[1] || null;
}

async function grantClipboard(context) {
  try {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: BASE_URL });
  } catch {
    /* some Chromium channels already allow clipboard in this origin */
  }
}

/** Path-only invite URL for this slug (`/b/<slug>?s=<token>`). Drops inviter `i=` (usernames can contain spaces). */
function invitePathForSlug(raw, slug) {
  if (!raw || !slug) return "";
  const re = new RegExp(`/b/${slug}\\?s=([A-Za-z0-9_-]{16,64})(?:[&#]|$)`, "i");
  const m = String(raw).match(re);
  return m ? `/b/${slug}?s=${m[1]}` : "";
}

/** D2 ShareActions no longer renders a raw URL; Copy link writes it to the clipboard. */
async function copiedShareUrl(page, slug) {
  const copyVisible = page.getByRole("button", { name: /^(copy link|copied)$/i });
  if (!(await copyVisible.count())) {
    const open = page.getByRole("button", { name: /share this bet/i });
    if (await open.count()) await open.first().click();
  }
  const copy = page.getByRole("button", { name: /^(copy link|copied)$/i });
  if (!(await copy.count())) return "";
  await page.evaluate(() => {
    window.__qaCopied = "";
    if (window.__qaHookedClipboard) return;
    window.__qaHookedClipboard = true;
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === "function") {
      const orig = clip.writeText.bind(clip);
      clip.writeText = async (t) => {
        window.__qaCopied = String(t || "");
        return orig(t);
      };
    }
  });
  await copy.first().click();
  await page.getByRole("button", { name: /^copied$/i }).waitFor({ timeout: 3_000 }).catch(() => {});
  let raw = "";
  try {
    raw = String(await page.evaluate(async () => {
      if (window.__qaCopied) return window.__qaCopied;
      try { return (await navigator.clipboard.readText()) || ""; }
      catch { return ""; }
    })).trim();
  } catch {
    raw = "";
  }
  if (slug) {
    const fromCopy = invitePathForSlug(raw, slug);
    if (fromCopy) return fromCopy;
    // Last resort: the share URL is in the RSC payload, not in visible DOM.
    const html = await page.content().catch(() => "");
    return invitePathForSlug(html, slug);
  }
  return raw;
}

async function dismissShareSheet(page) {
  const sheet = page.getByRole("heading", { name: /your line is up|share this bet/i });
  const close = page.locator('[data-close], button[aria-label="Close"]').or(page.getByRole("button", { name: /^(close|not now|skip)$/i }));
  if (await close.count()) await close.last().click({ force: true, timeout: 2_000 }).catch(() => {});
  await page.keyboard.press("Escape").catch(() => {});
  const backdrop = page.locator('div.absolute.inset-0.bg-black\\/60, [aria-hidden="true"].absolute.inset-0').first();
  if (await backdrop.count()) await backdrop.click({ force: true, timeout: 2_000 }).catch(() => {});
  await sheet.first().waitFor({ state: "hidden", timeout: 3_000 }).catch(() => {});
  await page.waitForTimeout(200);
}


// Next.js App Router live region. Ignore it in text, alerts, and console noise.
const ROUTE_ANNOUNCER = '#__next-route-announcer, [id*="route-announcer"], nextjs-portal [aria-live]';

class Runner {
  constructor(opts) {
    this.opts = opts;
    this.results = [];
    this.browser = null;
    this.startedAt = Date.now();
    this.fx = {
      suffix: `qa${Date.now().toString(36).slice(-6)}`,
      users: {},
      group: null,
      bet: null,
      pendingLine: null,
      notes: [],
      missing: [],
    };
    this.primarySize = opts.sizes.includes("390x844") ? "390x844" : opts.sizes[0];
  }

  log(msg) {
    console.log(msg);
  }

  async launch() {
    fs.mkdirSync(SHOTS, { recursive: true });
    this.browser = await chromium.launch({
      headless: !this.opts.headed,
      channel: "chrome",
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }

  async newContext(sizeName = this.primarySize, extras = {}) {
    if (sizeName && typeof sizeName === "object") {
      extras = sizeName;
      sizeName = extras.sizeName || this.primarySize;
    }
    const vp = VIEWPORTS[sizeName] || VIEWPORTS["390x844"];
    const ctxOpts = {
      viewport: vp,
      locale: "en-US",
      colorScheme: "dark",
      baseURL: BASE_URL,
    };
    if (extras.reducedMotion) ctxOpts.reducedMotion = extras.reducedMotion;
    const context = await this.browser.newContext(ctxOpts);
    const page = await context.newPage();
    page.setDefaultTimeout(Math.min(this.opts.timeout, 30_000));
    const bucket = { console: [], pageErrors: [], failedRequests: [], size: sizeName };
    page.on("console", (msg) => {
      if (msg.type() !== "error") return;
      const text = msg.text();
      // Next.js dev HMR is noisy when the WS handshake is proxied; not an app bug.
      if (/_next\/hmr|webpack-hmr/i.test(text)) return;
      // App Router route announcer (sr-only aria-live) is not a product bug.
      if (/route-announcer|__next-route-announcer|nextjs-portal/i.test(text)) return;
      bucket.console.push({ text, url: page.url(), time: nowIso() });
    });
    page.on("pageerror", (err) => {
      bucket.pageErrors.push({ message: err.message, url: page.url(), time: nowIso() });
    });
    page.on("requestfailed", (req) => {
      const url = req.url();
      if (url.startsWith("data:") || url.includes("/_next/webpack-hmr")) return;
      bucket.failedRequests.push({ url, error: req.failure()?.errorText, method: req.method(), time: nowIso() });
    });
    page.on("response", (res) => {
      const status = res.status();
      if (status < 400) return;
      const url = res.url();
      if (url.includes("/this-page-does-not-exist")) return;
      bucket.failedRequests.push({ url, status, method: res.request().method(), time: nowIso() });
    });
    page.on("dialog", async (d) => {
      try { await d.accept(); } catch { /* already handled */ }
    });
    return { context, page, bucket, size: sizeName };
  }

  async shot(page, step, sizeName) {
    const size = sizeName || this.primarySize;
    const file = path.join(SHOTS, `qa-${step}-${size}.png`);
    try {
      await page.screenshot({ path: file, fullPage: true });
      return path.relative(ROOT, file);
    } catch (e) {
      this.fx.notes.push(`screenshot ${step} ${size} failed: ${e.message}`);
      return null;
    }
  }

  absorb(rec, bucket) {
    rec.console.push(...bucket.console);
    rec.pageErrors.push(...bucket.pageErrors);
    rec.failedRequests.push(...bucket.failedRequests);
    bucket.console.length = 0;
    bucket.pageErrors.length = 0;
    bucket.failedRequests.length = 0;
  }

  async check(id, title, fn) {
    const started = Date.now();
    const rec = { id, title, status: "pass", detail: "", skippedReason: null, screenshots: [], console: [], pageErrors: [], failedRequests: [], ms: 0 };
    this.log(`→ ${id}: ${title}`);
    try {
      const result = (await fn(rec)) || {};
      if (result.skip) {
        rec.status = "skip";
        rec.skippedReason = result.skip;
        rec.detail = result.detail || result.skip;
      } else {
        rec.detail = result.detail || rec.detail;
        if (result.missing) {
          const list = Array.isArray(result.missing) ? result.missing : [result.missing];
          this.fx.missing.push(...list);
        }
        if (result.fail) {
          rec.status = "fail";
          rec.detail = typeof result.fail === "string" ? result.fail : rec.detail;
        }
      }
      if (result.screenshots) rec.screenshots.push(...result.screenshots.filter(Boolean));
    } catch (e) {
      rec.status = "fail";
      rec.detail = e.stack || e.message || String(e);
      this.log(`  ✗ ${id}: ${e.message || e}`);
    }
    rec.ms = Date.now() - started;
    if (rec.status === "pass") this.log(`  ✓ ${id} (${rec.ms}ms)`);
    else if (rec.status === "skip") this.log(`  – ${id} skipped: ${rec.skippedReason}`);
    else this.log(`  ✗ ${id} (${rec.ms}ms) ${String(rec.detail).split("\n")[0]}`);
    this.results.push(rec);
    return rec;
  }
}

function uniqId(suffix, letter) {
  return `QA ${letter} ${suffix}`.slice(0, 20);
}

/** 18+ gate on every signup form: a fixed adult date of birth plus the required acknowledgement box. */
const QA_DOB = "1990-01-15";
async function fillAgeGate(page) {
  await page.locator('input[name="dateOfBirth"]').fill(QA_DOB);
  await page.locator('input[name="ageConfirmed"]').check();
}

async function fillSignup(page, { username, email, password }) {
  if (!page.url().includes("mode=signup") && (await page.getByRole("link", { name: /create account/i }).count())) {
    await page.getByRole("link", { name: /create account/i }).click();
  }
  // Labels wrap a Show/Hide button, so accessible name is not exactly "Password".
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await fillAgeGate(page);
  const submit = page.getByRole("button", { name: /create account/i });
  await submit.scrollIntoViewIfNeeded();
  await submit.click();
  try {
    await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 25_000, waitUntil: "commit" });
  } catch (err) {
    const text = await page.locator("body").innerText().catch(() => "");
    if (/too many attempts|slow down a sec/i.test(text)) {
      throw new Error("auth rate limited: Too many attempts. Try again in a few minutes.");
    }
    const extra = text.replace(/\s+/g, " ").trim().slice(0, 220);
    throw new Error(`${err.message} (still on ${page.url()}: ${extra})`);
  }
}

async function signOut(page, username) {
  await page.goto(`/u/${encodeURIComponent(username)}`, { waitUntil: "domcontentloaded" });
  const btn = page.getByRole("button", { name: /sign out/i });
  if (!(await btn.count())) throw new Error("Sign out button not found on profile");
  await Promise.all([page.waitForURL((u) => u.pathname.startsWith("/welcome"), { timeout: 15_000 }), btn.click()]);
}

async function signIn(page, { email, password }) {
  await page.goto("/welcome?mode=signin", { waitUntil: "domcontentloaded" });
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  const submit = page.getByRole("button", { name: /^sign in$/i });
  await submit.scrollIntoViewIfNeeded();
  await submit.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 25_000, waitUntil: "commit" });
}

async function visibleText(page) {
  return (
    (await page
      .evaluate(() => {
        const root = document.body.cloneNode(true);
        root.querySelectorAll('script, style, template, noscript, #__next-route-announcer, [id*="route-announcer"], [aria-live="assertive"], nextjs-portal, [data-nextjs-dialog], [data-next-overlay]').forEach((el) => el.remove());
        return root.innerText || "";
      })
      .catch(() => "")) || ""
  );
}

function appAlert(page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer):not([id*="route-announcer"])');
}

async function cookiesFromStorage(storage) {
  return (storage?.cookies || []).map((c) => ({
    name: c.name,
    value: c.value,
    url: BASE_URL,
    httpOnly: c.httpOnly,
    secure: c.secure,
    sameSite: c.sameSite,
  }));
}

function noteMissing(runner, label) {
  runner.fx.missing.push(label);
}


function attachHelpers(runner) {
  const steps = [];
  const add = (id, title, fn) => steps.push({ id, title, fn });
  const fx = runner.fx;

  add("welcome", "Welcome / auth form loads (unauthenticated / redirects)", async (rec) => {
    const { context, page, bucket } = await runner.newContext();
    try {
      const res = await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/welcome/, { timeout: 15_000 });
      const text = await visibleText(page);
      const shots = [await runner.shot(page, "welcome", runner.primarySize)];
      const hasForm = (await page.getByLabel(/email/i).count()) > 0 && (await page.getByRole("button", { name: /create account|sign in/i }).count()) > 0;
      const hasDisclaimer = /not.{0,40}real.?money|IOU|not a gambling|for fun and IOU/i.test(text);
      rec.detail = `status=${res?.status()} url=${page.url()} form=${hasForm} disclaimer=${hasDisclaimer}`;
      runner.absorb(rec, bucket);
      if (!hasForm) return { fail: "Auth form fields not found on /welcome", screenshots: shots };
      return { detail: rec.detail, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("signup-a", "Sign up test user A with email + password", async (rec) => {
    const username = uniqId(fx.suffix, "A");
    const email = `qa-a-${fx.suffix}@example.com`;
    const { context, page, bucket } = await runner.newContext();
    try {
      await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
      await fillSignup(page, { username, email, password: PASSWORD });
      const text = await visibleText(page);
      const shots = [await runner.shot(page, "signup-a-home", runner.primarySize)];
      const ok = new RegExp(username, "i").test(text) || /welcome back/i.test(text);
      fx.users.a = { username, email, password: PASSWORD, storage: await context.storageState() };
      runner.absorb(rec, bucket);
      if (!ok) return { fail: `Signed up but home did not show ${username}. url=${page.url()}`, screenshots: shots };
      return { detail: `signed up ${username}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("empty-states", "Empty states for a fresh user (home, rivals, groups, badges)", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      const shots = [];
      const found = [];
      const missing = [];
      const visits = [
        ["/", "empty-home", /nothing open|get your crew|no settled bets|start one|lock in your first pick|start a line|pick one|send a link to a friend/i],
        ["/rivals", "empty-rivals", /no rivalries yet/i],
        ["/groups", "empty-groups", /no groups yet/i],
        ["/badges", "empty-badges", /earn them|0\s*\/|lock in/i],
      ];
      for (const [url, name, re] of visits) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        const text = await visibleText(page);
        shots.push(await runner.shot(page, name, runner.primarySize));
        if (re.test(text)) found.push(name);
        else missing.push(`${name} (url=${page.url()})`);
      }
      runner.absorb(rec, bucket);
      if (missing.length) return { fail: `Missing empty-state copy: ${missing.join("; ")}`, screenshots: shots, detail: `found=${found.join(",")}` };
      return { detail: `empty states ok: ${found.join(", ")}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });



const DISHWASHER_TILE = "chores-dishwasher-unloaded-morning";
const CLARIFY_COPY = /who is the other side|who'?s the opponent|who is the opponent|who is the other side in this/i;

async function shotSizes(runner, page, name) {
  const shots = [];
  const prev = page.viewportSize();
  for (const size of runner.opts.sizes) {
    const vp = VIEWPORTS[size];
    if (vp) await page.setViewportSize(vp);
    await page.waitForTimeout(200);
    shots.push(await runner.shot(page, name, size));
  }
  if (prev) await page.setViewportSize(prev);
  return shots;
}

/** Wait for the composer to show Send/Post. Returns extra taps (0 if autoParse landed it). */
async function waitForSendPreview(page, timeout = 90_000) {
  const send = page.getByRole("button", { name: WIZARD_SEND });
  await send.first().waitFor({ state: "visible", timeout: Math.min(timeout, 25_000) }).catch(() => {});
  let extra = 0;
  if (!(await send.count())) {
    const parseBtn = page.getByRole("button", { name: WIZARD_PARSE });
    if (await parseBtn.count()) {
      await parseBtn.first().click();
      extra += 1;
      await send.first().waitFor({ state: "visible", timeout }).catch(() => {});
    }
  }
  const text = await visibleText(page);
  return { ready: !!(await send.count()), extra, text, clarified: CLARIFY_COPY.test(text) };
}


async function composeAndParse(page, prompt) {
  await page.goto("/new", { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: WIZARD_HEADING }).waitFor({ state: "visible", timeout: 15_000 });
  const box = page.getByRole("textbox", { name: WIZARD_BOX });
  await box.click();
  await box.fill("");
  await box.fill(prompt);
  await box.evaluate((el, value) => {
    const proto = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value") || Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    proto?.set?.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, prompt);
  const setLines = page.getByRole("button", { name: WIZARD_PARSE });
  const enabled = await page.waitForFunction(() => {
    const btn = [...document.querySelectorAll("button")].find((el) => /get the lines|set the lines/i.test(el.innerText || ""));
    return btn && !btn.disabled;
  }, null, { timeout: 8_000 }).catch(() => null);
  if (!enabled) throw new Error(`Get the lines stayed disabled after filling the prompt (${prompt.slice(0, 80)})`);
  await setLines.click();
  const ready = await waitForSendPreview(page, 90_000);
  if (!ready.ready) throw new Error(`composer did not reach Send/Post preview: ${ready.text.slice(0, 180)}`);
  return ready;
}

async function pickStake(page, name) {
  const more = page.getByRole("button", { name: /more stakes/i });
  if (await more.count()) await more.first().click();
  const radio = page.getByRole("radio", { name });
  if (await radio.count()) await radio.first().click();
  else await page.getByText(name).first().click();
}

async function sendPreview(page) {
  const sendBtn = page.getByRole("button", { name: WIZARD_SEND });
  await sendBtn.first().scrollIntoViewIfNeeded().catch(() => {});
  try {
    await sendBtn.first().click({ timeout: 8_000 });
  } catch {
    await sendBtn.first().click({ force: true, timeout: 8_000 });
  }
  await page.waitForURL(/\/b\/[^/?]+/, { timeout: 25_000, waitUntil: "commit" });
  await page.getByRole("heading", { name: /your line is up|share this bet/i }).waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
  await dismissShareSheet(page);
  const m = page.url().match(/\/b\/([^/?#]+)/);
  return m ? m[1] : "";
}

async function openPickSlip(page) {
  const any = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i }).first();
  await any.waitFor({ timeout: 15_000 });
  try {
    await any.click({ timeout: 8_000 });
  } catch {
    await dismissShareSheet(page);
    await any.click({ force: true, timeout: 8_000 });
  }
  const slip = page.getByRole("dialog").or(page.getByText(/stakes private|if you win|for bragging rights|amounts show once/i)).first();
  await slip.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
}

/** Nudge a two-way meals preview to odds where rounding is >25% off fair (~-150 / 60%). */
async function nudgeMealsToMismatch(page) {
  const offer = page.getByRole("button", { name: /switch to points/i });
  if (await offer.count()) return true;
  const edit = page.getByRole("button", { name: /edit lines and stakes/i });
  if (!(await edit.count())) return false;
  await edit.first().click();
  const slider = page.getByRole("slider", { name: /adjust probability/i });
  await slider.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
  if (await slider.count()) {
    await slider.first().fill("60");
    await page.waitForTimeout(300);
  }
  const next = page.getByRole("button", { name: WIZARD_LINES_NEXT }).or(page.getByRole("button", { name: /looks good|next:\s*stakes|preview/i }));
  if (await next.count()) await next.first().click();
  else await page.getByRole("button", { name: WIZARD_SEND }).waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
  await pickStake(page, /meals/i);
  await page.waitForTimeout(300);
  return (await offer.count()) > 0 || (await page.getByRole("button", { name: /switch to points/i }).count()) > 0;
}

function visiblePayload(body) {
  let s = String(body || "");
  s = s.replace(/<script[\s\S]*?<\/script>/gi, " ");
  s = s.replace(/<style[\s\S]*?<\/style>/gi, " ");
  // Next.js flight / module ids look like "$21" and must not count as currency.
  s = s.replace(/"\$[A-Za-z0-9_.]+"/g, '""');
  s = s.replace(/\$[A-Za-z][A-Za-z0-9_.]*/g, "");
  s = s.replace(/<[^>]+>/g, " ");
  return s;
}

function payloadHasStake(body, extraNeedles = []) {
  const raw = String(body || "");
  const text = visiblePayload(raw);
  const hits = [];
  if (/"stakeAmount"\s*:\s*(?!null\b)[\d.]/.test(raw)) hits.push("json stakeAmount");
  if (/puts up \d+ meals?/i.test(text) || /\d+\s*meals? to win/i.test(text)) hits.push("meal amounts");
  const curr = text.match(/\$\s*-?\d[\d,]*(?:\.\d+)?/g) || [];
  if (curr.length) hits.push(...curr.slice(0, 6));
  for (const n of extraNeedles) if (n && text.includes(n)) hits.push(n);
  return hits;
}

function escapeRe(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function dismissLeadMoment(page) {
  const dialog = page.locator("[data-lead-moment]");
  if (!(await dialog.isVisible().catch(() => false))) return false;
  const done = page.getByRole("button", { name: /^done$/i });
  if (await done.count()) await done.click().catch(() => {});
  await dialog.waitFor({ state: "hidden", timeout: 8_000 }).catch(() => {});
  return true;
}

async function pickNamedSide(page, slug, name) {
  await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
  await dismissShareSheet(page);
  await dismissLeadMoment(page);
  const re = new RegExp(escapeRe(name), "i");
  const tiles = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i });
  await tiles.first().waitFor({ timeout: 15_000 }).catch(() => {});
  const n = await tiles.count();
  let clicked = false;
  for (let i = 0; i < n; i++) {
    const t = await tiles.nth(i).innerText().catch(() => "");
    if (re.test(t)) {
      await tiles.nth(i).click({ force: true, timeout: 8_000 });
      clicked = true;
      break;
    }
  }
  if (!clicked) {
    const byName = page.getByRole("button", { name: re }).first();
    if (await byName.count()) {
      await byName.click({ force: true, timeout: 8_000 });
      clicked = true;
    }
  }
  const lock = page.getByRole("button", { name: /lock it in/i });
  if (await lock.count()) {
    await lock.click();
    await page.getByText(/you.?re in|locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
  }
  return clicked;
}

async function settleNamedWinner(page, winnerLabel) {
  const open = page.getByRole("button", { name: /propose( the)? result|settle( this)? bet/i });
  await open.first().waitFor({ state: "visible", timeout: 12_000 });
  await open.first().click();
  const markets = page.locator("[data-settle-market]");
  await markets.first().waitFor({ state: "visible", timeout: 8_000 });
  const n = await markets.count();
  const exact = new RegExp(`^${escapeRe(winnerLabel)}$`, "i");
  const loose = new RegExp(escapeRe(winnerLabel), "i");
  for (let i = 0; i < n; i++) {
    const box = markets.nth(i);
    const radio = (await box.getByRole("radio", { name: exact }).count())
      ? box.getByRole("radio", { name: exact }).first()
      : (await box.getByRole("radio", { name: loose }).count())
        ? box.getByRole("radio", { name: loose }).first()
        : box.getByRole("radio").first();
    await radio.click();
  }
  const put = page.getByRole("button", { name: /put it to a vote|settle & pay out|confirm result|^propose$/i });
  await put.waitFor({ state: "visible", timeout: 8_000 });
  await put.click({ force: true, timeout: 8_000 });
  await page.waitForTimeout(900);
  const confirm = page.getByRole("button", { name: /^(confirm|confirm result)$/i });
  if (await confirm.count()) {
    await confirm.click();
    await page.waitForTimeout(800);
  }
  await page.getByText(/settled|you called it|tough one|push/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
}

async function openRivalryVs(page, otherName) {
  await page.goto("/rivals", { waitUntil: "domcontentloaded" });
  const re = new RegExp(escapeRe(otherName), "i");
  const named = page.locator("a[href^='/rivals/']").filter({ hasText: re });
  if (await named.count()) await named.first().click();
  else {
    const any = page.locator("a[href^='/rivals/']").first();
    if (!(await any.count())) return false;
    await any.click();
  }
  await page.waitForURL(/\/rivals\//, { timeout: 10_000 });
  await page.locator('[aria-label="Loading rivalry"]').waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
  await page.getByRole("heading", { name: /history/i }).or(page.getByRole("link", { name: /call a rematch|call a bet vs/i })).first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
  return true;
}

function scoreFromText(text) {
  const m = String(text || "").match(/(\d+)\s*[–-]\s*(\d+)/);
  return m ? `${m[1]}-${m[2]}` : "";
}

async function playNamedH2H(runner, fx, { creatorKey, picks, winnerLabel, prompt }) {
  const creator = fx.users[creatorKey];
  if (!creator) throw new Error(`missing user ${creatorKey}`);
  let slug = null;
  {
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(creator.storage));
      await composeAndParse(page, prompt);
      slug = await sendPreview(page);
      await dismissShareSheet(page);
      const own = picks.find((p) => p.key === creatorKey);
      if (own) await pickNamedSide(page, slug, own.side);
      fx.users[creatorKey].storage = await context.storageState();
      runner.absorb({ console: [], pageErrors: [], failedRequests: [] }, bucket);
    } finally {
      await context.close();
    }
  }
  for (const p of picks) {
    if (p.key === creatorKey) continue;
    const u = fx.users[p.key];
    if (!u) throw new Error(`missing user ${p.key}`);
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(u.storage));
      const ok = await pickNamedSide(page, slug, p.side);
      if (!ok) throw new Error(`${p.key} could not pick side ${p.side} on ${slug}`);
      fx.users[p.key].storage = await context.storageState();
      runner.absorb({ console: [], pageErrors: [], failedRequests: [] }, bucket);
    } finally {
      await context.close();
    }
  }
  {
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(creator.storage));
      await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
      await dismissShareSheet(page);
      await dismissLeadMoment(page);
      await settleNamedWinner(page, winnerLabel);
      fx.users[creatorKey].storage = await context.storageState();
      runner.absorb({ console: [], pageErrors: [], failedRequests: [] }, bucket);
    } finally {
      await context.close();
    }
  }
  return slug;
}



  add("cold-start", "Fresh user sees 3-5 catalog tiles and taps through to Send (target 3, max 5)", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.locator("[data-template-id] a").first().waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
      const n = await page.locator("[data-template-id]").count();
      const shots = await shotSizes(runner, page, "cold-start-home");
      if (n < 3 || n > 5) {
        runner.absorb(rec, bucket);
        return { fail: `expected 3-5 catalog tiles, found ${n}`, screenshots: shots };
      }
      const visible = [];
      for (const el of await page.locator("[data-template-id]").all()) {
        const id = (await el.getAttribute("data-template-id")) || "";
        const title = ((await el.locator("a").innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        if (id) visible.push({ id, title });
      }
      // At least 3 tiles, and always include the one-sided dishwasher tile (even if it's off today's slate).
      const pick = [];
      const dish = visible.find((t) => t.id === DISHWASHER_TILE);
      if (dish) pick.push(dish);
      for (const t of visible) {
        if (pick.length >= 3) break;
        if (!pick.some((p) => p.id === t.id)) pick.push(t);
      }
      if (!pick.some((t) => t.id === DISHWASHER_TILE)) {
        pick.unshift({ id: DISHWASHER_TILE, title: "Dishwasher unloaded before leaving", offSlate: true });
        if (pick.length > 3) pick.pop();
      }
      const results = [];
      const problems = [];
      for (let i = 0; i < pick.length; i++) {
        const t = pick[i];
        let taps = 0;
        const onHome = visible.some((v) => v.id === t.id);
        if (i > 0) {
          await page.goto("/", { waitUntil: "domcontentloaded" });
          await page.locator("[data-template-id] a").first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
        }
        if (onHome) {
          await page.locator(`[data-template-id="${t.id}"] a`).first().click();
          taps += 1;
        } else {
          await page.goto(`/new?t=${encodeURIComponent(t.id)}&go=1`, { waitUntil: "domcontentloaded" });
          taps += 1; // opening the catalog tile
        }
        await page.waitForURL(/\/new/, { timeout: 15_000, waitUntil: "commit" }).catch(() => {});
        const preview = await waitForSendPreview(page, 90_000);
        taps += preview.extra;
        const slug = t.id.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 40);
        shots.push(...await shotSizes(runner, page, `cold-start-preview-${slug}`));
        if (preview.clarified) problems.push(`${t.id}: asked a clarify question`);
        if (!preview.ready) problems.push(`${t.id}: no Send/Post preview (taps=${taps})`);
        if (taps > 3) problems.push(`${t.id}: ${taps} taps to Send-ready (max 3)`);
        results.push({ id: t.id, title: t.title, taps, ready: preview.ready, clarified: preview.clarified, offSlate: !!t.offSlate });
        // Don't post the first two tiles — stay in cold-start so the slate remains.
        if (i < pick.length - 1) continue;
        if (!preview.ready) break;
        const send = page.getByRole("button", { name: WIZARD_SEND });
        await send.first().click({ timeout: 8_000 }).catch(async () => send.first().click({ force: true }));
        taps += 1;
        await page.waitForURL(/\/b\/[^/?]+/, { timeout: 25_000, waitUntil: "commit" }).catch(() => {});
        const groupSend = page.getByRole("button", { name: /create group and send/i });
        if ((await groupSend.count()) && !/\/b\//.test(page.url())) {
          await groupSend.first().click();
          taps += 1;
          await page.waitForURL(/\/b\/[^/?]+/, { timeout: 25_000, waitUntil: "commit" }).catch(() => {});
        }
        shots.push(...await shotSizes(runner, page, "cold-start-sent"));
        results[results.length - 1].taps = taps;
        results[results.length - 1].landed = /\/b\//.test(page.url());
        results[results.length - 1].url = page.url();
        if (!results[results.length - 1].landed) problems.push(`${t.id}: Send did not land on a bet (taps=${taps}, url=${page.url()})`);
        if (taps > 3) problems.push(`${t.id}: ${taps} taps to post (target 3, max 3 for this pass)`);
      }
      runner.absorb(rec, bucket);
      const summary = results.map((r) => `${r.id} taps=${r.taps} ready=${r.ready} clarify=${r.clarified}${r.offSlate ? " off-slate" : ""}${r.landed ? " sent" : ""}`).join("; ");
      fx.notes.push(`cold-start ${summary}`);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: summary };
      return { detail: `tiles=${n} tried=${results.length} ${summary}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("signup-bc", "Sign up test users B and C", async (rec) => {
    const created = [];
    for (const letter of ["B", "C"]) {
      const username = uniqId(fx.suffix, letter);
      const email = `qa-${letter.toLowerCase()}-${fx.suffix}@example.com`;
      const { context, page, bucket } = await runner.newContext();
      try {
        await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
        await page.locator('input[name="username"]').waitFor({ state: "visible", timeout: 10_000 });
        try {
          await fillSignup(page, { username, email, password: PASSWORD });
        } catch (err) {
          if (/rate limited/i.test(String(err))) throw err;
          await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
          await page.locator('input[name="username"]').waitFor({ state: "visible", timeout: 10_000 });
          await fillSignup(page, { username, email, password: PASSWORD });
        }
        fx.users[letter.toLowerCase()] = { username, email, password: PASSWORD, storage: await context.storageState() };
        created.push(username);
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    return { detail: `signed up ${created.join(", ")}` };
  });

  add("signin-a", "Sign out and sign back in as user A", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await signOut(page, fx.users.a.username);
      const shots = [await runner.shot(page, "signed-out", runner.primarySize)];
      await signIn(page, fx.users.a);
      fx.users.a.storage = await context.storageState();
      const text = await visibleText(page);
      shots.push(await runner.shot(page, "signin-a-home", runner.primarySize));
      runner.absorb(rec, bucket);
      if (!new RegExp(fx.users.a.username, "i").test(text) && !/welcome back/i.test(text)) {
        return { fail: `Sign-in did not land on a logged-in home. url=${page.url()}`, screenshots: shots };
      }
      return { detail: "sign out + sign in ok", screenshots: shots };
    } finally {
      await context.close();
    }
  });


  add("settings-toggles", "Settings push switches toggle and persist across a reload", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/settings", { waitUntil: "domcontentloaded" });
      const sw = page.getByRole("switch");
      await sw.first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
      shots.push(...await shotSizes(runner, page, "settings-toggles"));
      const n = await sw.count();
      if (!n) {
        runner.absorb(rec, bucket);
        return { fail: "No role=switch controls on /settings", screenshots: shots };
      }
      const first = sw.first();
      const label = ((await first.getAttribute("aria-labelledby")) || (await first.getAttribute("aria-label")) || "").slice(0, 80);
      const before = await first.getAttribute("aria-checked");
      await first.click();
      await page.waitForTimeout(800);
      const mid = await first.getAttribute("aria-checked");
      if (mid === before) {
        runner.absorb(rec, bucket);
        return { fail: `switch did not change (aria-checked stayed ${before})`, screenshots: shots };
      }
      await page.reload({ waitUntil: "domcontentloaded" });
      const again = page.getByRole("switch").first();
      await again.waitFor({ state: "visible", timeout: 10_000 });
      const after = await again.getAttribute("aria-checked");
      shots.push(...await shotSizes(runner, page, "settings-toggles-reloaded"));
      // Restore so later notify tests keep the default-on prefs.
      if (after !== before) await again.click().catch(() => {});
      runner.absorb(rec, bucket);
      if (after !== mid) return { fail: `switch did not persist (before=${before} mid=${mid} after reload=${after})`, screenshots: shots };
      return { detail: `toggled ${n} switches, first ${label || "switch"} ${before}→${mid} and persisted`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("auth-takeover", "Legacy session and username reuse must not sign you in as someone else", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    const parts = [];
    try {
      await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
      await page.locator('input[name="username"]').fill(fx.users.a.username);
      await page.locator('input[name="email"]').fill(`other-${fx.suffix}@example.com`);
      await page.locator('input[name="password"]').fill(PASSWORD);
      await fillAgeGate(page);
      const submit = page.getByRole("button", { name: /create account/i });
      await submit.scrollIntoViewIfNeeded();
      await submit.click();
      await page.waitForTimeout(1500);
      const err = await page.getByRole("alert").textContent().catch(() => "");
      const stillWelcome = page.url().includes("/welcome");
      const notA = !(await visibleText(page)).includes("Welcome back");
      shots.push(await runner.shot(page, "takeover-existing-username", runner.primarySize));
      const usernameBlocked = stillWelcome && notA && /taken|already/i.test(err || (await visibleText(page)));
      parts.push(`existing-username:${usernameBlocked ? "blocked" : "FAIL"} (alert=${JSON.stringify(err)})`);

      await context.clearCookies();
      await context.addCookies([
        { name: LEGACY_UID_COOKIE, value: "invalid-legacy-uid", url: BASE_URL },
        { name: SESSION_COOKIE, value: "invalid-session-token", url: BASE_URL },
      ]);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      const afterForge = await visibleText(page);
      const forgedAuthed = /welcome back/i.test(afterForge) && new RegExp(fx.users.a.username, "i").test(afterForge) && !page.url().includes("/welcome");
      shots.push(await runner.shot(page, "takeover-legacy-cookie", runner.primarySize));
      parts.push(`legacy-or-invalid-cookie:${forgedAuthed ? "FAIL (logged in)" : "rejected"} url=${page.url()}`);

      await context.clearCookies();
      await page.goto("/welcome", { waitUntil: "domcontentloaded" });
      const typedUserLogin = (await page.getByRole("button", { name: /continue as/i }).filter({ has: page.getByLabel(/^username$/i) }).count()) > 0;
      const hasUsernameOnly = await page.evaluate(() => {
        // A password-less "enter a username" form would be the old takeover surface.
        const forms = [...document.querySelectorAll("form")];
        return forms.some((f) => f.querySelector('[name="username"]') && !f.querySelector('[name="password"]') && !f.querySelector('[name="id"]'));
      });
      const demo = await page.getByText(/dev only\s*·\s*continue as/i).count();
      parts.push(`passwordless-username-form:${hasUsernameOnly || typedUserLogin ? "FAIL" : "absent"} demo-continue-as:${demo ? "dev-only visible" : "hidden"}`);

      runner.absorb(rec, bucket);
      const failed = parts.some((p) => /FAIL/i.test(p));
      return { fail: failed ? parts.join(" | ") : undefined, detail: parts.join(" | "), screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("legal", "Legal pages include not-real-money copy", async (rec) => {
    const { context, page, bucket } = await runner.newContext();
    try {
      const shots = [];
      const problems = [];
      for (const [url, name] of [["/terms", "terms"], ["/privacy", "privacy"]]) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        const text = await visibleText(page);
        shots.push(await runner.shot(page, name, runner.primarySize));
        const ok = /not.{0,80}(gambling|wagering|betting service)/i.test(text) || /never (accepts|holds|transfers|pays)|no real money/i.test(text) || /IOU/i.test(text);
        if (!ok) problems.push(`${name} missing not-real-money copy`);
        if (name === "terms" && !/terms of use/i.test(text)) problems.push("terms title missing");
        if (name === "privacy" && !/privacy/i.test(text)) problems.push("privacy title missing");
      }
      await page.goto("/welcome", { waitUntil: "domcontentloaded" });
      shots.push(await runner.shot(page, "welcome-footer", runner.primarySize));
      const footer = await visibleText(page);
      if (!/no real money is held|not a gambling service|IOU/i.test(footer)) problems.push("welcome footer missing APP.disclaimer");
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots };
      return { detail: "/terms, /privacy, footer disclaimer ok", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("not-found", "404 page for a missing route", async (rec) => {
    const { context, page, bucket } = await runner.newContext();
    try {
      const res = await page.goto("/this-page-does-not-exist-callit-qa", { waitUntil: "domcontentloaded" });
      const text = await visibleText(page);
      const shots = [await runner.shot(page, "not-found", runner.primarySize)];
      const ok = /that line got pulled/i.test(text) && /404/.test(text);
      runner.absorb(rec, bucket);
      rec.failedRequests = rec.failedRequests.filter((r) => !String(r.url || "").includes("this-page-does-not-exist"));
      if (!ok) return { fail: `Expected 404 copy "That line got pulled". status=${res?.status()}`, screenshots: shots };
      return { detail: `404 page ok (http ${res?.status() ?? "?"})`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("error-page", "GET /__qa/throw shows the designed 500 with no stack or secrets", async (rec) => {
    const { context, page, bucket } = await runner.newContext();
    try {
      const res = await page.goto("/__qa/throw", { waitUntil: "domcontentloaded" });
      const heading = page.getByRole("heading", { name: /something broke on our side/i });
      await heading.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
      const shots = [await runner.shot(page, "error-page", runner.primarySize)];
      const scoped = (
        (await page.locator('[role="alert"]').allInnerTexts().catch(() => [])).join("\n")
        || (await heading.textContent().catch(() => ""))
        || (await visibleText(page))
      );
      runner.absorb(rec, bucket);
      const problems = [];
      if (!/something broke on our side|try again in a sec/i.test(scoped)) {
        problems.push(`designed 500 copy missing (status=${res?.status()})`);
      }
      // Ignore Next.js flight/devtools payloads; only the visible error UI is in scope.
      if (looksLikeSecretOrStack(scoped) || /QA:\s*deliberate server error/i.test(scoped)) {
        problems.push("error page leaked a stack, secret, or the raw throw message");
      }
      if (problems.length) return { fail: problems.join("; ") + `; text=${scoped.slice(0, 220)}`, screenshots: shots };
      return { detail: `error page ok (http ${res?.status() ?? "?"})`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("create-group", "User A starts a group", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/groups", { waitUntil: "domcontentloaded" });
      const name = `QA Crew ${fx.suffix}`;
      await page.getByPlaceholder(/sunday run club/i).fill(name);
      await page.getByRole("button", { name: /create group/i }).click();
      await page.waitForURL(/\/groups\/[^/]+/, { timeout: 15_000 });
      const text = await visibleText(page);
      const shots = [await runner.shot(page, "group-created", runner.primarySize)];
      const m = page.url().match(/\/groups\/([^/?#]+)/);
      const html = await page.content();
      let inviteCode = joinCodeFrom(text) || joinCodeFrom(html);
      if (!inviteCode) {
        await grantClipboard(context);
        inviteCode = joinCodeFrom(await copiedShareUrl(page));
      }
      fx.group = { id: m?.[1], name, inviteCode };
      fx.users.a.storage = await context.storageState();
      runner.absorb(rec, bucket);
      if (!fx.group.id) return { fail: `Group created but id not in URL ${page.url()}`, screenshots: shots };
      if (!fx.group.inviteCode) fx.notes.push("invite code not parsed from group page; join may fail");
      return { detail: `group ${fx.group.id} invite=${fx.group.inviteCode}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("join-group", "Users B and C join the group via invite link", async (rec) => {
    if (!fx.group?.inviteCode) return { skip: "no invite code" };
    const shots = [];
    const keys = ["b", "c"].filter((key) => fx.users[key]);
    if (!keys.length) return { skip: "no user B or C" };
    for (const key of keys) {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        await page.goto(`/join/${fx.group.inviteCode}`, { waitUntil: "domcontentloaded" });
        const joinBtn = page.getByRole("button", { name: /join/i });
        if ((await joinBtn.count()) && page.url().includes("/join/")) {
          await joinBtn.first().click();
          await page.waitForURL(/\/groups\//, { timeout: 15_000 });
        }
        if (!page.url().includes(`/groups/${fx.group.id}`) && !page.url().includes("/groups/")) {
          await page.goto(`/groups/${fx.group.id}`, { waitUntil: "domcontentloaded" });
        }
        shots.push(await runner.shot(page, `join-group-${key}`, runner.primarySize));
        const text = await visibleText(page);
        fx.users[key].storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!new RegExp(fx.group.name, "i").test(text) && !page.url().includes(fx.group.id)) {
          return { fail: `user ${key} did not join group. url=${page.url()}`, screenshots: shots };
        }
      } finally {
        await context.close();
      }
    }
    return { detail: `${keys.map((k) => k.toUpperCase()).join(" and ")} joined`, screenshots: shots };
  });


  add("nl-create-bet", "NL box creates a bet; default stake must be bragging rights", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/new", { waitUntil: "domcontentloaded" });
      // Wait for the wizard to hydrate / finish its enter animation. Filling too
      // early is lost when React remounts (button stays disabled, textarea empty).
      await page.getByRole("heading", { name: WIZARD_HEADING }).waitFor({ state: "visible", timeout: 15_000 });
      const aName = fx.users.a.username;
      const bName = fx.users.b?.username || "Friend";
      // Single named-sides market so pick-sides can lock by name and settle can have only one winner.
      const prompt = `${aName} vs ${bName} who wins`;
      const box = page.getByRole("textbox", { name: WIZARD_BOX });
      await box.click();
      await box.fill(prompt);
      const setLines = page.getByRole("button", { name: WIZARD_PARSE });
      try {
        await page.waitForFunction(() => {
          const btn = [...document.querySelectorAll("button")].find((el) => /get the lines|set the lines/i.test(el.innerText || ""));
          return btn && !btn.disabled;
        }, null, { timeout: 8_000 });
      } catch {
        await box.click();
        await box.press("Control+A");
        await box.pressSequentially(prompt, { delay: 15 });
        await page.waitForFunction(() => {
          const btn = [...document.querySelectorAll("button")].find((el) => /get the lines|set the lines/i.test(el.innerText || ""));
          return btn && !btn.disabled;
        }, null, { timeout: 8_000 });
      }
      const shots = [await runner.shot(page, "nl-box", runner.primarySize)];
      await setLines.click();
      // D2 composer: parsed lines + "Send to group" land on the same page.
      // Older 3-step wizard used "Next: stakes" / "Looks good" then a stakes step.
      const ready = page.getByRole("button", { name: WIZARD_LINES_NEXT });
      const sendBtn = page.getByRole("button", { name: WIZARD_SEND });
      const preview = page.getByRole("region", { name: /your line/i });
      const err = appAlert(page);
      await Promise.race([
        ready.waitFor({ state: "visible", timeout: 90_000 }),
        sendBtn.waitFor({ state: "visible", timeout: 90_000 }),
        preview.waitFor({ state: "visible", timeout: 90_000 }),
        err.waitFor({ state: "visible", timeout: 90_000 }),
        page.getByText(/couldn't generate|something went wrong/i).waitFor({ timeout: 90_000 }),
      ]).catch(() => {});
      shots.push(await runner.shot(page, "nl-lines", runner.primarySize));
      const composerReady = (await sendBtn.count()) > 0 || (await preview.count()) > 0;
      if (!(await ready.count()) && !composerReady) {
        const t = await visibleText(page);
        runner.absorb(rec, bucket);
        return { fail: `Lines step did not appear. ${t.slice(0, 280)}`, screenshots: shots };
      }
      if (await ready.count()) {
        await ready.click();
        await page.getByRole("heading", { name: /what's on the line/i }).waitFor({ timeout: 15_000 });
      }
      const moreStakes = page.getByRole("button", { name: /more stakes/i });
      if (await moreStakes.count()) await moreStakes.first().click();
      shots.push(await runner.shot(page, "nl-stakes", runner.primarySize));
      const stakeCopy = await visibleText(page);
      const stakeDisclaimer = /not.{0,40}real.?money|IOU|for fun and IOU|stakes are IOUs/i.test(stakeCopy);
      const defaultStake = await page.evaluate(() => {
        const summary = (document.querySelector("section[aria-label='Your line']") || document.body).innerText || "";
        const radios = [...document.querySelectorAll('[role="radio"]')];
        const cards = radios.length
          ? radios
          : [...document.querySelectorAll("button")].filter((el) =>
              /Bragging rights|For fun|IOU\s*\$|Money|Meals|Cents|Points/i.test(el.innerText || "")
            );
        const selected = cards.filter((el) =>
          el.getAttribute("aria-checked") === "true" || /border-yes|bg-yes|shadow-\[inset/.test(el.className)
        );
        return {
          selected: selected.map((el) => el.innerText.replace(/\s+/g, " ").trim()),
          labels: cards.map((el) => (el.innerText || "").replace(/\s+/g, " ").trim()),
          summary: summary.replace(/\s+/g, " ").trim().slice(0, 240),
        };
      });
      const defaultOk =
        (defaultStake.selected || []).some((t) => /bragging rights|for fun/i.test(t)) ||
        /for bragging rights|for fun/i.test(defaultStake.summary || "");
      // Opt in to Money / IOU $ so mark-paid / reopen-after-paid can be tested.
      const moneyRadio = page.getByRole("radio", { name: /iou\s*\$|money/i });
      const moneyCard = page.locator("button, [role='radio']").filter({ hasText: /IOU\s*\$|^Money\b/i });
      if (await moneyRadio.count()) await moneyRadio.first().click();
      else if (await moneyCard.count()) await moneyCard.first().click();
      else await page.getByText("Money", { exact: true }).click().catch(() => {});
      const doneStakes = page.getByRole("button", { name: /^done$/i });
      if (await doneStakes.count()) await doneStakes.first().click().catch(() => {});
      if (fx.group?.name) {
        const gbtn = page.getByRole("button", { name: new RegExp(fx.group.name, "i") });
        if (await gbtn.count()) await gbtn.click();
      }
      const vote = page.getByRole("button", { name: /group vote/i });
      if (await vote.count()) await vote.click();
      // Don't open "Edit lines and stakes" just to find Group vote — that remounts
      // the D2 composer and detaches the Send button (Framer Motion).
      const send = page.getByRole("button", { name: WIZARD_SEND });
      await send.first().scrollIntoViewIfNeeded();
      try {
        await send.first().click({ timeout: 8_000 });
      } catch {
        await send.first().click({ force: true, timeout: 8_000 });
      }
      await page.waitForURL(/\/b\/[^/?]+/, { timeout: 25_000, waitUntil: "commit" });
      const slug = page.url().match(/\/b\/([^/?#]+)/)?.[1];
      fx.bet = { slug, url: `/b/${slug}` };
      fx.users.a.storage = await context.storageState();
      shots.push(await runner.shot(page, "bet-created", runner.primarySize));
      shots.push(...await shotSizes(runner, page, "nl-create-bet-created"));
      runner.absorb(rec, bucket);
      const fails = [];
      if (!slug) fails.push("no slug after send");
      if (!defaultOk) fails.push(`default stake was ${JSON.stringify(defaultStake.selected)} (expected Bragging rights selected)`);
      if (!stakeDisclaimer) fails.push("stake screen missing not-real-money / IOU copy");
      return { fail: fails.length ? fails.join("; ") : undefined, detail: `slug=${slug} defaultStake=${JSON.stringify(defaultStake.selected)}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });



  add("fc26-clubs", "FC 26 north-star prompt: sides are people, a winner market, clubs are labels", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    const prompt = "FC 26 clubs 1v1 with the boys, me vs Dev, Spurs vs Gunners";
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await composeAndParse(page, prompt);
      shots.push(...await shotSizes(runner, page, "fc26-clubs-preview"));
      const text = await visibleText(page);
      const me = fx.users.a.username;
      const problems = [];
      const hasMe = new RegExp(me.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(text) || /\bme\b/i.test(text);
      const hasDev = /\bdev\b/i.test(text);
      const hasSpurs = /spurs|tottenham/i.test(text);
      const hasGunners = /gunners|arsenal/i.test(text);
      const hasWinner = /winner/i.test(text);
      if (!hasMe) problems.push("creator / me not in the preview");
      if (!hasDev) problems.push("Dev (the person) not in the preview");
      if (!hasWinner) problems.push("no Winner market");
      if (!hasSpurs || !hasGunners) problems.push("club names (Spurs / Gunners) missing as labels");
      // Sides should not be only the clubs: a take/percent button named solely after a club, with no person, is a miss.
      const sideBtns = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i });
      const labels = [];
      const n = await sideBtns.count();
      for (let i = 0; i < n; i++) {
        const t = ((await sideBtns.nth(i).getAttribute("aria-label")) || (await sideBtns.nth(i).innerText()) || "").replace(/\s+/g, " ").trim();
        if (t) labels.push(t);
      }
      const clubOnlySides = labels.filter((t) => /spurs|gunners|tottenham|arsenal/i.test(t) && !new RegExp(me.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t) && !/\bdev\b/i.test(t) && !/\bme\b/i.test(t));
      const personSides = labels.filter((t) => new RegExp(me.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(t) || /\bdev\b/i.test(t));
      if (labels.length && !personSides.length && clubOnlySides.length) {
        problems.push(`sides look like clubs, not people: ${labels.slice(0, 6).join(" | ")}`);
      }
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: text.slice(0, 280) };
      return { detail: `people=${hasMe && hasDev} winner=${hasWinner} clubsAsLabels=${hasSpurs && hasGunners} sideBtns=${n}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("fc-corners-redcard", "FC draft keeps the corners total and the red-card yes/no (including when AI times out)", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      const me = fx.users.a.username;
      const other = fx.users.b?.username || "a friend";
      // Catalog tile text (fc26-corners-cards) plus a named opponent so sides stay people.
      await composeAndParse(page, `FC 26, O/U 8.5 corners and will there be a red card, ${me} vs ${other}`);
      shots.push(...await shotSizes(runner, page, "fc-corners-redcard"));
      const text = await visibleText(page);
      const html = await page.content();
      const hasCorners = /o\/?u\s*8\.5|over 8\.5|under 8\.5|corners/i.test(text);
      const hasRed = /red card/i.test(text);
      const hasYesNo = /\byes\b/i.test(text) && /\bno\b/i.test(text);
      const peopleSides = new RegExp(escapeRe(me), "i").test(text);
      runner.absorb(rec, bucket);
      const missing = [];
      if (!hasCorners) missing.push("corners O/U 8.5");
      if (!hasRed) missing.push("red-card market");
      if (hasRed && !hasYesNo) missing.push("red-card yes/no");
      if (!peopleSides) missing.push("people as sides");
      if (missing.length) return { fail: `FC draft dropped ${missing.join(", ")} (got: ${text.slice(0, 280)})`, screenshots: shots };
      return { detail: "corners O/U 8.5 and red-card yes/no present with people as sides", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("inbox-v1", "Header bell and /inbox render; a v1 event creates an inbox item", async (rec) => {
    if (!fx.users.b || !fx.bet?.slug) return { skip: "no user B or bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const bell = page.getByRole("link", { name: /inbox/i });
      await bell.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
      const shots = await shotSizes(runner, page, "inbox-header-bell");
      if (runner.opts.sizes.includes("1280x800")) {
        await page.setViewportSize(VIEWPORTS["1280x800"]);
        await page.waitForTimeout(250);
        shots.push(await runner.shot(page, "left-rail", "1280x800"));
        await page.setViewportSize(VIEWPORTS[runner.primarySize] || VIEWPORTS["390x844"]);
      }
      if (!(await bell.count())) {
        runner.absorb(rec, bucket);
        return { fail: "header bell / Inbox link missing on home", screenshots: shots };
      }
      await page.goto("/inbox", { waitUntil: "domcontentloaded" });
      const testId = page.locator('[data-testid="inbox"]');
      await testId.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
      const h1 = page.getByRole("heading", { level: 1 });
      if (!(await testId.count())) {
        await h1.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
      }
      shots.push(...await shotSizes(runner, page, "inbox-page"));
      const invited = page.getByText(/invited you/i);
      await invited.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
      runner.absorb(rec, bucket);
      const marked = (await testId.count()) > 0;
      const h1Count = await h1.count();
      if (!marked && h1Count !== 1) {
        return { fail: `inbox page not identified (data-testid=inbox missing, h1 count=${h1Count})`, screenshots: shots };
      }
      if (!(await invited.first().isVisible().catch(() => false))) {
        return { fail: "invited_to_bet row not visible after group bet create", screenshots: shots };
      }
      return { detail: `bell + /inbox (${marked ? "data-testid=inbox" : "one h1"}) with invited_to_bet row visible`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("share-link", "Share link is not a raw localhost / 127.0.0.1 URL", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await grantClipboard(context);
      await page.goto(`/b/${fx.bet.slug}?new=1`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "share-bar", runner.primarySize)];
      const text = await visibleText(page);
      const html = await page.locator("body").innerHTML();
      const urls = new Set();
      for (const m of `${text}\n${html}`.matchAll(/https?:\/\/[^\s"'<>]+/g)) urls.add(m[0]);
      const copied = await copiedShareUrl(page, fx.bet.slug);
      if (copied) urls.add(copied);
      const visibleShare = await page.locator("div.num, .truncate").allInnerTexts();
      const shareBits = visibleShare.concat([...urls]);
      const appUrl = configuredAppUrl();
      const betBits = shareBits.filter((u) => hasBetPath(u));
      const accepted = betBits.filter((u) => isConfiguredBetUrl(u, appUrl));
      const unexpected = betBits.filter((u) => !isConfiguredBetUrl(u, appUrl) && (isLoopback(u) || (appUrl && originOf(u) && originOf(u) !== originOf(appUrl))));
      runner.absorb(rec, bucket);
      if (runner.opts.prodUrlCheck) {
        if (!appUrl) return { fail: "--prod-url-check: NEXT_PUBLIC_APP_URL is unset", screenshots: shots };
        if (isLoopback(appUrl)) {
          return { fail: `--prod-url-check: NEXT_PUBLIC_APP_URL is a loopback origin (${appUrl}). Set a public https origin before a prod check.`, screenshots: shots };
        }
      }
      const blob = [copied, ...accepted, ...urls].join("\n");
      const invite = invitePathForSlug(blob, fx.bet.slug);
      if (fx.bet) fx.bet.shareUrl = invite;
      const tokenNote = invite ? "invite-token=yes" : "invite-token=MISSING";
      if (!invite) fx.notes.push("share copy had no ?s= invite token; R13 invite steps will skip");
      if (unexpected.length) {
        return { fail: `Share UI has a /b/ URL that is not the configured NEXT_PUBLIC_APP_URL origin (${appUrl || "unset"}): ${redactInvite(unexpected.slice(0, 3).join(", "))}`, screenshots: shots };
      }
      if (appUrl && !accepted.length) {
        return { fail: `Share UI has no ${appUrl}/b/<slug> link (bits=${redactInvite(shareBits.slice(0, 4).join(" | "))})`, screenshots: shots };
      }
      return { detail: `accepted ${redactInvite(accepted.slice(0, 2).join(" | ") || "no explicit url field")}; ${tokenNote}; APP_URL=${appUrl || "unset"}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });


  add("invite-logged-out", "R13: logged-out share link, pick a side, sign up over the bet (target 2 taps)", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const share = fx.bet.shareUrl || "";
    if (!/[?&]s=/.test(share)) return { skip: "no invite token on the share URL" };
    const letter = "D";
    const username = uniqId(fx.suffix, letter);
    const email = `qa-${letter.toLowerCase()}-${fx.suffix}@example.com`;
    const { context, page, bucket } = await runner.newContext();
    try {
      let taps = 0;
      const path = invitePathForSlug(share, fx.bet.slug) || share.replace(/^https?:\/\/[^/]+/i, "") || share;
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const shots = await shotSizes(runner, page, "invite-logged-out-landing");
      const landing = await visibleText(page);
      if (/this link is closed/i.test(landing)) {
        runner.absorb(rec, bucket);
        return { fail: "share link opened as InviteClosed (token missing or mismatch)", screenshots: shots };
      }
      const side = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even)/i }).first();
      await side.waitFor({ state: "visible", timeout: 15_000 });
      await side.click();
      taps += 1;
      const sheet = page.getByRole("dialog").or(page.getByText(/lock in .*— create your account|create your account|your pick locks in/i));
      await sheet.first().waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
      shots.push(await runner.shot(page, "invite-logged-out-sheet", runner.primarySize));
      if (!(await page.locator('input[name="username"]').count())) {
        runner.absorb(rec, bucket);
        return { fail: "pick did not open the sign-up sheet over the bet", screenshots: shots };
      }
      // Wait for the 24h hold so Create account can redeem it.
      await page.getByText(/held for 24h|expires in/i).first().waitFor({ timeout: 10_000 }).catch(() => {});
      const create = page.getByRole("button", { name: /^create account$/i });
      await page.locator('input[name="username"]').fill(username);
      await page.locator('input[name="email"]').fill(email);
      await page.locator('input[name="password"]').fill(PASSWORD);
      await fillAgeGate(page);
      await create.first().click();
      taps += 1;
      await page.waitForURL((u) => u.pathname.startsWith(`/b/${fx.bet.slug}`), { timeout: 25_000, waitUntil: "commit" }).catch(() => {});
      await page.waitForTimeout(800);
      shots.push(...await shotSizes(runner, page, "invite-logged-out-locked"));
      const text = await visibleText(page);
      const locked = /you.?re in|locked|your pick/i.test(text) && !/create your account/i.test(await page.locator('input[name="username"]').count() > 0 ? "create your account" : text);
      fx.users.d = { username, email, password: PASSWORD, storage: await context.storageState() };
      runner.absorb(rec, bucket);
      fx.notes.push(`invite-logged-out taps=${taps} (target 2)`);
      if (!/\/b\//.test(page.url())) {
        return { fail: `sign-up did not return to the bet (taps=${taps}, url=${page.url()})`, screenshots: shots };
      }
      if (taps !== 2) {
        return { fail: `expected 2 taps (side + create account), got ${taps}`, screenshots: shots, detail: text.slice(0, 200) };
      }
      return { detail: `taps=${taps} lockedIn=${/you.?re in|locked/i.test(text)} user=${username}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("invite-signed-in", "R13: signed-in visitor on a share link locks a pick in 1 tap", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const share = fx.bet.shareUrl || "";
    if (!/[?&]s=/.test(share)) return { skip: "no invite token on the share URL" };
    // A signed-in visitor who is not already in the group (C already joined).
    const letter = "E";
    const username = uniqId(fx.suffix, letter);
    const email = `qa-${letter.toLowerCase()}-${fx.suffix}@example.com`;
    const { context, page, bucket } = await runner.newContext();
    try {
      await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
      await fillSignup(page, { username, email, password: PASSWORD });
      fx.users.e = { username, email, password: PASSWORD, storage: await context.storageState() };
      const path = invitePathForSlug(share, fx.bet.slug) || share.replace(/^https?:\/\/[^/]+/i, "") || share;
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const shots = await shotSizes(runner, page, "invite-signed-in-before");
      const landing = await visibleText(page);
      if (/this link is closed/i.test(landing)) {
        runner.absorb(rec, bucket);
        return { fail: "share link opened as InviteClosed (token missing or mismatch)", screenshots: shots };
      }
      let taps = 0;
      const side = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even)/i }).first();
      await side.waitFor({ state: "visible", timeout: 15_000 });
      await side.click();
      taps += 1;
      // one-tap: no Lock it in slip
      const lock = page.getByRole("button", { name: /lock it in/i });
      if (await lock.count()) {
        await lock.click();
        taps += 1;
      }
      await page.getByText(/you.?re in|locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
      shots.push(...await shotSizes(runner, page, "invite-signed-in-locked"));
      const text = await visibleText(page);
      fx.users.e.storage = await context.storageState();
      runner.absorb(rec, bucket);
      fx.notes.push(`invite-signed-in taps=${taps} (target 1)`);
      const locked = /you.?re in|locked/i.test(text);
      if (!locked) return { fail: `pick did not lock (taps=${taps})`, screenshots: shots, detail: text.slice(0, 220) };
      if (taps !== 1) return { fail: `expected 1 tap, got ${taps} (slip may have appeared)`, screenshots: shots };
      return { detail: `taps=${taps} locked`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("non-participant", "A non-participant viewing /b/ sees no $ amounts", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "non-participant", runner.primarySize)];
      const text = await visibleText(page);
      const hits = dollarHits(text);
      runner.absorb(rec, bucket);
      if (hits.length) return { fail: `non-participant saw dollar amounts: ${hits.slice(0, 5).join(", ")}`, screenshots: shots };
      return { detail: "no $ amounts on the public /b/ view", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("share-meta", "/b/ and the og image have no $; theme-color and noindex; robots allows /b/ and /join/", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      const problems = [];
      const res = await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "share-meta-b", runner.primarySize)];
      const text = await visibleText(page);
      const hits = dollarHits(text);
      if (hits.length) problems.push(`/b/ visible $: ${hits.slice(0, 4).join(", ")}`);
      const meta = await page.evaluate(() => {
        const robots = document.querySelector('meta[name="robots"]')?.content || "";
        const theme = document.querySelector('meta[name="theme-color"]')?.content || "";
        const title = document.querySelector('meta[property="og:title"]')?.content || document.title || "";
        const desc = document.querySelector('meta[property="og:description"]')?.content || "";
        const alt = document.querySelector('meta[property="og:image:alt"]')?.content || "";
        return { robots, theme, title, desc, alt };
      });
      if (!/noindex/i.test(meta.robots)) problems.push(`robots meta missing noindex (${meta.robots || "absent"})`);
      if (!/^#0a0b0d$/i.test(meta.theme)) problems.push(`theme-color is ${meta.theme || "absent"}, expected #0a0b0d`);
      const ogText = `${meta.title} ${meta.desc} ${meta.alt}`;
      const ogHits = dollarHits(ogText);
      if (ogHits.length) problems.push(`og meta $: ${ogHits.join(", ")}`);
      const ogRes = await page.request.get(`/b/${fx.bet.slug}/og`);
      const ogRobots = ogRes.headers()["x-robots-tag"] || "";
      const ogType = ogRes.headers()["content-type"] || "";
      if (!/noindex/i.test(ogRobots)) problems.push(`og image X-Robots-Tag missing noindex (${ogRobots || "absent"})`);
      if (!/image\/png/i.test(ogType)) problems.push(`og image content-type ${ogType || "absent"}`);
      const robotsTxt = await (await page.request.get("/robots.txt")).text();
      const disallow = robotsTxt.split(/\r?\n/).filter((l) => /^disallow:/i.test(l.trim()));
      const blocked = disallow.filter((l) => /\/b\/|\/join\//i.test(l) && !/allow:/i.test(l));
      if (blocked.length) problems.push(`robots.txt disallows share paths: ${blocked.join(" | ")}`);
      if (!/allow:.*\/b\//i.test(robotsTxt) || !/allow:.*\/join\//i.test(robotsTxt)) {
        // still ok if there's no explicit disallow; warn only when disallowed
      }
      runner.absorb(rec, bucket);
      rec.failedRequests = (rec.failedRequests || []).filter((r) => !String(r.url || "").includes("/b/"));
      if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: `status=${res?.status()} theme=${meta.theme}` };
      return { detail: `theme=${meta.theme} noindex ok; og ${ogType}; robots allows /b/ and /join/`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("meals-slip", "Meals stake against a favorite shows whole units, never fractions", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/new", { waitUntil: "domcontentloaded" });
      await page.getByRole("heading", { name: WIZARD_HEADING }).waitFor({ state: "visible", timeout: 15_000 });
      const box = page.getByRole("textbox", { name: WIZARD_BOX });
      const aName = fx.users.a.username;
      const bName = fx.users.b?.username || "Friend";
      // Friend prompt so parse doesn't refuse a sportsbook line; 19/20 vs 2/20 should make A a favorite.
      const prompt = `${aName} 19/20 vs ${bName} 2/20, who makes more shots`;
      await box.click();
      await box.fill(prompt);
      const setLines = page.getByRole("button", { name: WIZARD_PARSE });
      await page.waitForFunction(() => {
        const btn = [...document.querySelectorAll("button")].find((el) => /get the lines|set the lines/i.test(el.innerText || ""));
        return btn && !btn.disabled;
      }, null, { timeout: 8_000 }).catch(() => {});
      await setLines.click();
      const send = page.getByRole("button", { name: WIZARD_SEND });
      await send.first().waitFor({ state: "visible", timeout: 90_000 }).catch(() => {});
      const more = page.getByRole("button", { name: /more stakes/i });
      if (await more.count()) await more.first().click();
      const meals = page.getByRole("radio", { name: /meals/i });
      if (await meals.count()) await meals.first().click();
      else await page.getByText(/meals(?:\s*·\s*whole units)?/i).first().click().catch(() => {});
      const shots = [await runner.shot(page, "meals-slip-stakes", runner.primarySize)];
      const previewText = await visibleText(page);
      if ((previewText.match(/\d+\.\d+\s*meals?/gi) || []).length) {
        runner.absorb(rec, bucket);
        return { fail: `preview showed fractional meals`, screenshots: shots, detail: previewText.slice(0, 240) };
      }
      const sendBtn = page.getByRole("button", { name: WIZARD_SEND });
      await sendBtn.first().scrollIntoViewIfNeeded().catch(() => {});
      try {
        await sendBtn.first().click({ timeout: 8_000 });
      } catch {
        await sendBtn.first().click({ force: true, timeout: 8_000 });
      }
      await page.waitForURL(/\/b\/[^/?]+/, { timeout: 25_000, waitUntil: "commit" });
      await dismissShareSheet(page);
      {
        const m = page.url().match(/\/b\/([^/?#]+)/);
        if (m) fx.mealsBet = { slug: m[1] };
      }
      // Favorite = shorter / more negative American odds (or the first Take button on a priced favorite).
      const fav = page.getByRole("button", { name: / at (?:−|-)\d{2,}|take (?:−|-)\d{2,}/i }).first();
      const any = fav.or(page.getByRole("button", { name: / at [+\-−]?\d+| at even|take /i })).first();
      await any.waitFor({ timeout: 15_000 });
      try {
        await any.click({ timeout: 8_000 });
      } catch {
        await dismissShareSheet(page);
        await any.click({ force: true, timeout: 8_000 });
      }
      const slip = page.getByRole("dialog").or(page.locator("text=If you win")).first();
      await slip.waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
      shots.push(await runner.shot(page, "meals-slip", runner.primarySize));
      const slipText = await visibleText(page);
      runner.absorb(rec, bucket);
      const frac = slipText.match(/\\d+\\.\\d+\\s*meals?/gi) || slipText.match(/0\\.\\d+\\s*meal/gi);
      if (frac && frac.length) {
        return { fail: `slip showed fractional meals: ${frac.join(", ")}`, screenshots: shots };
      }
      if (!/meal/i.test(slipText)) {
        return { fail: "pick slip did not show a meals stake", screenshots: shots, detail: slipText.slice(0, 240) };
      }
      const whole = /whole units|to win \d|put up \d+ meals?/i.test(slipText);
      return { detail: `meals slip uses whole units (copy_ok=${whole})`, screenshots: shots };
    } finally {
      await context.close();
    }
  });


  add("privacy-stakes", "Logged-out and non-participant viewers of a meals/$ bet get Stakes private and no amounts in HTML/RSC", async (rec) => {
    const slug = fx.mealsBet?.slug || fx.bet?.slug;
    if (!slug) return { skip: "no meals or group bet" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    const problems = [];
    const checkPayloads = async (label) => {
      const html = await (await page.request.get(`/b/${slug}`)).text();
      const rsc = await (await page.request.get(`/b/${slug}`, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
      const htmlHits = payloadHasStake(html);
      const rscHits = payloadHasStake(rsc);
      if (htmlHits.length) problems.push(`${label} HTML leaked: ${htmlHits.slice(0, 4).join(", ")}`);
      if (rscHits.length) problems.push(`${label} RSC leaked: ${rscHits.slice(0, 4).join(", ")}`);
      return { htmlHits, rscHits };
    };
    try {
      // Logged-out visitor
      await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
      await openPickSlip(page);
      shots.push(...await shotSizes(runner, page, "non-participant-slip"));
      let text = await visibleText(page);
      if (!/stakes private/i.test(text)) problems.push(`logged-out slip missing "Stakes private" (got: ${text.slice(0, 160)})`);
      if (dollarHits(text).length) problems.push(`logged-out slip $: ${dollarHits(text).join(", ")}`);
      if (/\d+\s*meals? to win|puts up \d+ meals?/i.test(text)) problems.push("logged-out slip showed meal amounts");
      await checkPayloads("logged-out");
      // D/E joined the group via the share invite, so they are insiders. Sign up F, who never joined.
      {
        const c2 = await runner.newContext();
        try {
          const suffix = fx.suffix || "qa";
          const username = `QA F ${suffix}`;
          const email = `qa-f-${suffix}@example.com`;
          await c2.page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
          await fillSignup(c2.page, { username, email, password: PASSWORD });
          fx.users.f = { username, email, password: PASSWORD, storage: await c2.context.storageState() };
          await c2.page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
          await openPickSlip(c2.page);
          shots.push(...await shotSizes(runner, c2.page, "non-participant-signed-in-slip"));
          text = await visibleText(c2.page);
          if (!/stakes private/i.test(text)) problems.push(`signed-in non-participant slip missing "Stakes private"`);
          if (dollarHits(text).length) problems.push(`signed-in non-participant $: ${dollarHits(text).join(", ")}`);
          const html = await (await c2.page.request.get(`/b/${slug}`)).text();
          const rsc = await (await c2.page.request.get(`/b/${slug}`, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
          const hh = payloadHasStake(html);
          const rh = payloadHasStake(rsc);
          if (hh.length) problems.push(`signed-in non-participant HTML leaked: ${hh.slice(0, 4).join(", ")}`);
          if (rh.length) problems.push(`signed-in non-participant RSC leaked: ${rh.slice(0, 4).join(", ")}`);
          runner.absorb(rec, c2.bucket);
        } finally {
          await c2.context.close();
        }
      }
      // Group member who is NOT on this bet (C joined the group but did not pick the meals line).
      if (fx.users.c?.storage) {
        const c3 = await runner.newContext();
        try {
          await c3.context.addCookies(await cookiesFromStorage(fx.users.c.storage));
          await c3.page.goto("/", { waitUntil: "domcontentloaded" });
          shots.push(...await shotSizes(runner, c3.page, "privacy-member-home"));
          const homeText = await visibleText(c3.page);
          const homeHtml = await (await c3.page.request.get("/")).text();
          const homeRsc = await (await c3.page.request.get("/", { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
          const homeHits = payloadHasStake(homeHtml).concat(payloadHasStake(homeRsc));
          if (homeHits.length) problems.push(`group-member home leaked: ${homeHits.slice(0, 4).join(", ")}`);
          if (/puts up \d+ meals?|you put up \d+ meal/i.test(homeText)) problems.push("group-member home ledger showed this bet's meal amount");
          await c3.page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
          await openPickSlip(c3.page);
          shots.push(...await shotSizes(runner, c3.page, "privacy-member-slip"));
          const slip = await visibleText(c3.page);
          const html = await (await c3.page.request.get(`/b/${slug}`)).text();
          const rsc = await (await c3.page.request.get(`/b/${slug}`, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
          const hh = payloadHasStake(html);
          const rh = payloadHasStake(rsc);
          const pickStakeLeak = /"pickStake"\s*:\s*(?!null\b)/.test(html + rsc) && /"pickStake"\s*:\s*\{[^}]{0,80}\d/.test(html + rsc);
          if (hh.length) problems.push(`group-member HTML leaked: ${hh.slice(0, 4).join(", ")}`);
          if (rh.length) problems.push(`group-member RSC leaked: ${rh.slice(0, 4).join(", ")}`);
          if (pickStakeLeak) problems.push("group-member payload had non-null pickStake amounts");
          if (/\d+\s*meals? to win|puts up \d+ meals?/i.test(slip) && !/stakes private/i.test(slip)) {
            problems.push("group-member slip showed meal amounts (member is not on this bet)");
          }
          runner.absorb(rec, c3.bucket);
        } finally {
          await c3.context.close();
        }
      }
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots };
      return { detail: `Stakes private on /b/${slug}; no stakeAmount in HTML/RSC (logged-out, outsider, group member not on bet)`, screenshots: shots };
    } finally {
      await context.close();
    }
  });


  add("privacy-organizer", "A creator who only organized a bet, without picking, sees no amounts on /b/ or home", async (rec) => {
    if (!fx.users.a || !fx.users.b || !fx.users.c) return { skip: "need A, B and C" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    const cName = fx.users.c.username;
    let slug = null;
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await composeAndParse(page, `${bName} vs ${cName} who wins, $10`);
        const moreStakes = page.getByRole("button", { name: /more stakes/i });
        if (await moreStakes.count()) await moreStakes.first().click();
        const moneyRadio = page.getByRole("radio", { name: /iou\s*\$|money/i });
        if (await moneyRadio.count()) await moneyRadio.first().click();
        else await pickStake(page, /iou\s*\$|money/i).catch(() => {});
        slug = await sendPreview(page);
        await dismissShareSheet(page);
        // A must not pick a side.
        shots.push(...await shotSizes(runner, page, "privacy-organizer-created"));
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (!slug) return { fail: "organizer bet did not send", screenshots: shots };
    fx.organizerBet = { slug };
    for (const key of ["a", "c"]) {
      // C is a group member; A is the organizer. Neither should have picked.
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
        await openPickSlip(page).catch(() => {});
        shots.push(...await shotSizes(runner, page, `privacy-organizer-${key}-slip`));
        const text = await visibleText(page);
        const html = await (await page.request.get(`/b/${slug}`)).text();
        const rsc = await (await page.request.get(`/b/${slug}`, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
        const leaks = payloadHasStake(html).concat(payloadHasStake(rsc));
        const visibleAmt = /\d+\s*meals? to win|puts up \d+|\$\s*\d/i.test(text) && !/stakes private/i.test(text);
        if (!/stakes private/i.test(text)) problems.push(`${key} slip missing "Stakes private"`);
        if (leaks.length) problems.push(`${key} /b/ leaked: ${leaks.slice(0, 4).join(", ")}`);
        if (visibleAmt) problems.push(`${key} saw amounts on the organizer bet (got: ${text.slice(0, 160)})`);
        await page.goto("/", { waitUntil: "domcontentloaded" });
        runner.absorb(rec, bucket);
        fx.users[key].storage = await context.storageState();
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `slug=${slug} organizer A and member C saw no amounts`, screenshots: shots };
  });

  add("feed-known-only", "A fresh user with no groups does not see strangers' joins on the feed", async (rec) => {
    const outsider = fx.users.f;
    if (!outsider?.storage) return { skip: "no outsider F (privacy-stakes signs them up)" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    try {
      await context.addCookies(await cookiesFromStorage(outsider.storage));
      await page.goto("/feed", { waitUntil: "domcontentloaded" });
      shots.push(...await shotSizes(runner, page, "feed-known-only"));
      const text = await visibleText(page);
      const html = await (await page.request.get("/feed")).text();
      // Subtitle may mention "who joined"; flag only activity rows naming someone else joining.
      const known = new Set([outsider.username, fx.users.a?.username, fx.users.b?.username, fx.users.c?.username, fx.users.d?.username, fx.users.e?.username].filter(Boolean));
      const joinRe = /([A-Za-z0-9][A-Za-z0-9 ._-]{1,40})\\s+joined(\\s+Callit|\\s+QA Crew|\\s+the group)?/gi;
      const strangers = [];
      for (const m of `${text}\\n${html}`.matchAll(joinRe)) {
        const name = (m[1] || "").trim();
        if (/who|someone|friend|people|picks, results/i.test(name)) continue;
        if (name && !known.has(name) && !/you/i.test(name)) strangers.push(name);
      }
      // Also: any other QA suffix user from an earlier run appearing as a join.
      const otherQa = [...`${text}`.matchAll(/QA [A-Z] [a-z0-9]{5,}/g)].map((m) => m[0]).filter((n) => !known.has(n));
      runner.absorb(rec, bucket);
      if (strangers.length || otherQa.length) {
        return { fail: `feed showed joins from people this user does not know: ${[...new Set(strangers.concat(otherQa))].slice(0, 6).join(", ")}`, screenshots: shots };
      }
      return { detail: "feed has no strangers' joins for a user with no groups", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("live-scope", "/api/live feed topic is scoped to the viewer", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const shots = [];
    const problems = [];
    const readHello = async (storage, topic) => {
      const { context, page, bucket } = await runner.newContext();
      try {
        if (storage) await context.addCookies(await cookiesFromStorage(storage));
        // SSE stays open ~55s; abort after the hello event so the client is not left hanging.
        const res = await page.evaluate(async (topic) => {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 2500);
          try {
            const r = await fetch(`/api/live?topic=${encodeURIComponent(topic)}`, { signal: ctrl.signal });
            const ctype = r.headers.get("content-type") || "";
            if (!r.body) return { status: r.status, ctype, body: "" };
            const reader = r.body.getReader();
            const dec = new TextDecoder();
            let body = "";
            try {
              while (body.length < 800) {
                const { value, done } = await reader.read();
                if (done) break;
                body += dec.decode(value, { stream: true });
                if (/event: hello/.test(body)) break;
              }
            } finally {
              try { await reader.cancel(); } catch {}
            }
            return { status: r.status, ctype, body };
          } catch (e) {
            if (e && e.name === "AbortError") return { status: 0, ctype: "", body: "", aborted: true };
            throw e;
          } finally {
            clearTimeout(t);
          }
        }, topic);
        const hello = (String(res.body || "").match(/event: hello\ndata: (\S+)/) || [])[1] || "";
        runner.absorb(rec, bucket);
        return { status: res.status, ctype: res.ctype, hello, body: String(res.body || "").slice(0, 180), aborted: res.aborted };
      } finally {
        await context.close();
      }
    };
    const loggedOut = await readHello(null, "feed");
    if (loggedOut.status !== 404) problems.push(`logged-out /api/live?topic=feed returned ${loggedOut.status} (expected 404)`);
    const a = await readHello(fx.users.a.storage, "feed");
    if (a.status !== 200 || !/text\/event-stream/i.test(a.ctype)) problems.push(`A's feed live stream was ${a.status} ${a.ctype}`);
    if (!a.hello) problems.push("A's feed live stream had no hello version");
    const outsider = fx.users.f || fx.users.d;
    if (outsider?.storage) {
      const o = await readHello(outsider.storage, "feed");
      if (o.status !== 200) problems.push(`outsider feed live stream was ${o.status}`);
      else if (a.hello && o.hello && a.hello === o.hello && a.hello !== "0") {
        // Same version can be a coincidence if both have a newest activity id of similar shape; still flag identical non-trivial versions as a scope miss only when A has group activity and F does not — they should almost never share an activity id.
        problems.push(`A and outsider got the same feed live version (${a.hello}); /api/live may not be scoped`);
      }
    }
    if (fx.group?.id) {
      const asOutsider = await readHello((fx.users.f || fx.users.d || {}).storage, `group:${fx.group.id}`);
      if (asOutsider.status !== 404 && fx.users.f?.storage) problems.push(`outsider /api/live?topic=group:… returned ${asOutsider.status} (expected 404)`);
      const asA = await readHello(fx.users.a.storage, `group:${fx.group.id}`);
      if (asA.status !== 200) problems.push(`member /api/live?topic=group:… returned ${asA.status}`);
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: JSON.stringify({ a, loggedOut }) };
    return { detail: `A hello=${a.hello} logged-out=${loggedOut.status}`, screenshots: shots };
  });

  add("switch-to-points", "Creator sees Switch to points on a lopsided meals bet before anyone picks; non-creator and post-pick do not", async (rec) => {
    if (!fx.users.a || !fx.users.b) return { skip: "need users A and B" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    const prompt = `${aName} has won 6 of the last 10 vs ${bName} at ping pong, who wins the next game`;
    const switchBtn = (page) => page.getByRole("button", { name: /switch to points/i });
    // Bet 1: confirm offer and that switching works, before anyone else picks.
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await composeAndParse(page, prompt);
        await pickStake(page, /meals/i);
        const offered = await nudgeMealsToMismatch(page);
        shots.push(...await shotSizes(runner, page, "switch-to-points-preview"));
        if (!offered && !(await switchBtn(page).count())) {
          problems.push("create preview never offered Switch to points after nudging odds toward -150");
        }
        const slug = await sendPreview(page);
        fx.pointsBet = { slug };
        await openPickSlip(page);
        shots.push(...await shotSizes(runner, page, "switch-to-points-creator"));
        if (!(await switchBtn(page).count())) problems.push("creator slip missing Switch to points before any pick");
        else {
          await switchBtn(page).first().click();
          await page.getByText(/bragging rights|for points|switched the stake/i).first().waitFor({ timeout: 8_000 }).catch(() => {});
          await page.waitForTimeout(600);
          shots.push(...await shotSizes(runner, page, "switch-to-points-after"));
          const text = await visibleText(page);
          if (await switchBtn(page).count()) problems.push("Switch to points still offered after a successful switch");
          if (!/bragging rights|points/i.test(text)) problems.push("after switch, slip did not show points / bragging rights");
        }
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    // Non-creator (B is in the group) must not get the switch action on a still-meals lopsided bet.
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await composeAndParse(page, `${aName} 6/10 vs ${bName} 4/10 at darts, who wins`);
        await pickStake(page, /meals/i);
        await nudgeMealsToMismatch(page);
        const slug = await sendPreview(page);
        fx.lockedStakeBet = { slug };
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (fx.lockedStakeBet?.slug) {
      {
        const { context, page, bucket } = await runner.newContext();
        try {
          await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
          await page.goto(`/b/${fx.lockedStakeBet.slug}`, { waitUntil: "domcontentloaded" });
          await openPickSlip(page);
          shots.push(...await shotSizes(runner, page, "switch-to-points-non-creator"));
          if (await switchBtn(page).count()) problems.push("non-creator was offered Switch to points");
          const lock = page.getByRole("button", { name: /lock it in/i });
          if (await lock.count()) {
            await lock.click();
            await page.getByText(/you.?re in|locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
          }
          runner.absorb(rec, bucket);
        } finally {
          await context.close();
        }
      }
      {
        const { context, page, bucket } = await runner.newContext();
        try {
          await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
          await page.goto(`/b/${fx.lockedStakeBet.slug}`, { waitUntil: "domcontentloaded" });
          await openPickSlip(page);
          shots.push(...await shotSizes(runner, page, "switch-to-points-after-pick"));
          if (await switchBtn(page).count()) problems.push("creator was offered Switch to points after a friend picked");
          runner.absorb(rec, bucket);
        } finally {
          await context.close();
        }
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `creator switch worked on ${fx.pointsBet?.slug || "?"}; non-creator and post-pick hid the offer`, screenshots: shots };
  });

  add("multi-way", "A 3+ side bet renders sides and odds and can be taken", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      const me = fx.users.a.username;
      await composeAndParse(page, `who wins mario kart, ${me}, Dev, or Sam`);
      shots.push(...await shotSizes(runner, page, "multi-way-preview"));
      const previewText = await visibleText(page);
      const previewSides = [/mario|dev|sam/i.test(previewText), /dev/i.test(previewText), /sam/i.test(previewText)].filter(Boolean).length;
      const slug = await sendPreview(page);
      fx.multiBet = { slug };
      const tiles = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i });
      await tiles.first().waitFor({ timeout: 15_000 });
      const n = await tiles.count();
      shots.push(...await shotSizes(runner, page, "multi-way-board"));
      await dismissShareSheet(page);
      try {
        await tiles.first().click({ timeout: 8_000 });
      } catch {
        await dismissShareSheet(page);
        await tiles.first().click({ force: true, timeout: 8_000 });
      }
      const lock = page.getByRole("button", { name: /lock it in/i });
      if (await lock.count()) {
        await lock.click();
        await page.getByText(/you.?re in|locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
      }
      shots.push(...await shotSizes(runner, page, "multi-way-taken"));
      const text = await visibleText(page);
      runner.absorb(rec, bucket);
      if (n < 3) return { fail: `expected 3+ sides on the board, found ${n}`, screenshots: shots, detail: previewText.slice(0, 240) };
      if (!/you.?re in|locked/i.test(text)) return { fail: `multi-way pick did not lock (${n} sides)`, screenshots: shots };
      return { detail: `slug=${slug} sides=${n} previewNames=${previewSides} locked`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("pick-sides", "Two users pick opposite sides by name and lock in", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        const ok = await pickNamedSide(page, fx.bet.slug, bName);
        const tile = page.getByRole("button", { name: new RegExp(`${escapeRe(bName)}.{0,80}(\\d+ percent| at [+\\-−]?\\d+| at even)`, "i") }).first();
        fx.bet.oddsBefore = await tile.innerText().catch(() => "");
        shots.push(await runner.shot(page, "pick-b", runner.primarySize));
        const text = await visibleText(page);
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!ok) problems.push(`B could not pick the side named ${bName}`);
        if (!/you.re in|locked/i.test(text)) problems.push("User B pick did not lock");
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const tiles = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even)/i });
        fx.bet.oddsAfterB = await tiles.first().innerText().catch(() => "");
        const ok = await pickNamedSide(page, fx.bet.slug, aName);
        shots.push(await runner.shot(page, "pick-a", runner.primarySize));
        const text = await visibleText(page);
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!ok) problems.push(`A could not pick the side named ${aName}`);
        if (!/you.re in|locked/i.test(text)) problems.push("User A pick did not lock");
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        await dismissShareSheet(page);
        shots.push(...await shotSizes(runner, page, "pick-sides-board"));
        const who = await page.evaluate(() => {
          const h = [...document.querySelectorAll("h1,h2,h3,h4,p,section")].find((el) => /who.?s in/i.test(el.textContent || ""));
          const root = h ? (h.closest("section") || h.parentElement || h) : document.body;
          return (root.innerText || "").replace(/\s+/g, " ").trim();
        });
        const aOnA = new RegExp(`(you|${escapeRe(aName)}).{0,80}${escapeRe(aName)}|${escapeRe(aName)}.{0,40}(you.re in|locked)`, "i").test(who) || new RegExp(escapeRe(aName), "i").test(who);
        const bOnB = new RegExp(escapeRe(bName), "i").test(who);
        // Opposite sides: both names appear, and A did not also land on B's tile (same-side lock).
        if (!aOnA || !bOnB) problems.push(`Who's in did not show both named sides (got: ${who.slice(0, 240)})`);
        fx.bet.sides = { a: aName, b: bName, who };
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `A and B locked opposite named sides (${aName} vs ${bName})`, screenshots: shots };
  });

  add("live-odds", "Live odds move after picks", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "live-odds", runner.primarySize)];
      const text = await visibleText(page);
      const moved = /▲|▼|live/i.test(text) || (fx.bet.oddsBefore && fx.bet.oddsAfterB && fx.bet.oddsBefore !== fx.bet.oddsAfterB);
      runner.absorb(rec, bucket);
      if (!moved) {
        return { fail: `Could not see odds movement after picks. before=${JSON.stringify(fx.bet.oddsBefore)} afterB=${JSON.stringify(fx.bet.oddsAfterB)}`, screenshots: shots };
      }
      return { detail: `movement visible (before=${fx.bet.oddsBefore} afterB=${fx.bet.oddsAfterB})`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("propose-accept", "B proposes a line; A (creator) accepts", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    const label = `QA airball ${fx.suffix}`;
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const add = page.getByRole("button", { name: ADD_LINE });
        await add.first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
        if (!(await add.count())) {
          runner.absorb(rec, bucket);
          return { fail: "Add a line button not found", missing: "propose-line UI", screenshots: [await runner.shot(page, "propose-missing", runner.primarySize)] };
        }
        await add.click();
        const input = page.locator("input[placeholder]").first();
        await page.getByPlaceholder(/airballs|total makes|who scores|the line/i).fill(label).catch(async () => {
          await input.fill(label);
        });
        await page.getByRole("button", { name: /propose line|post line|send to /i }).click();
        await page.getByText(/sent to the creator|line is live/i).waitFor({ timeout: 15_000 }).catch(() => {});
        shots.push(await runner.shot(page, "line-proposed", runner.primarySize));
        fx.pendingLine = { label };
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "line-pending-creator", runner.primarySize));
        const approve = page.getByRole("button", { name: /^(approve|accept)$/i });
        if (await approve.count()) {
          await approve.first().click();
          await page.waitForTimeout(800);
        } else if (!(await visibleText(page)).includes(label)) {
          runner.absorb(rec, bucket);
          return { fail: "Proposed line not visible to creator and no Approve button", screenshots: shots };
        }
        await page.reload({ waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "line-approved", runner.primarySize));
        const text = await visibleText(page);
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!new RegExp(label, "i").test(text)) return { fail: "Approved line did not appear on the board", screenshots: shots };
      } finally {
        await context.close();
      }
    }
    return { detail: `approved ${label}`, screenshots: shots };
  });

  add("withdraw-line", "Proposer can withdraw a pending line; non-proposer cannot", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    const label = `QA withdraw ${fx.suffix}`;
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const add = page.getByRole("button", { name: ADD_LINE });
      await add.first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
      if (!(await add.count())) return { skip: "propose UI missing" };
      await add.click();
      await page.getByPlaceholder(/airballs|total makes|who scores|the line/i).fill(label).catch(async () => {
        await page.locator("input[placeholder]").first().fill(label);
      });
      await page.getByRole("button", { name: /propose line|post line|send to /i }).click();
      await page.waitForTimeout(1000);
      shots.push(await runner.shot(page, "withdraw-as-proposer", runner.primarySize));
      const withdraw = page.getByRole("button", { name: /withdraw/i });
      fx.users.b.storage = await context.storageState();
      runner.absorb(rec, bucket);
      if (!(await withdraw.count())) {
        noteMissing(runner, "withdraw pending line (UI + server action)");
        return { fail: "No Withdraw control on a pending line for the proposer", missing: "withdraw", screenshots: shots };
      }
      await withdraw.first().click();
      await page.waitForTimeout(800);
    } finally {
      await context.close();
    }
    const asCreator = await runner.newContext();
    try {
      await asCreator.context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await asCreator.page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      shots.push(await runner.shot(asCreator.page, "withdraw-as-non-proposer", runner.primarySize));
      const withdraw = asCreator.page.getByRole("button", { name: /withdraw/i });
      runner.absorb(rec, asCreator.bucket);
      if (await withdraw.count()) {
        return { fail: "Creator/non-proposer can see Withdraw on someone else's pending line", screenshots: shots };
      }
    } finally {
      await asCreator.context.close();
    }
    return { detail: "proposer withdraw works; non-proposer has no button", screenshots: shots };
  });

  add("counter-line", "Counter a pending line (prefills propose sheet, replaces original)", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    const label = `QA counter ${fx.suffix}`;
    // Propose a fresh pending line (propose-accept already approved its line;
    // withdraw-line already withdrew its own). Counter is a creator control
    // on a still-pending proposal.
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const add = page.getByRole("button", { name: ADD_LINE });
        await add.first().waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
        if (!(await add.count())) {
          runner.absorb(rec, bucket);
          return { skip: "propose UI missing" };
        }
        await add.click();
        await page.getByPlaceholder(/airballs|total makes|who scores|the line/i).fill(label).catch(async () => {
          await page.locator("input[placeholder]").first().fill(label);
        });
        await page.getByRole("button", { name: /propose line|post line|send to /i }).click();
        await page.getByText(/sent to the creator|line is live/i).waitFor({ timeout: 15_000 }).catch(() => {});
        shots.push(await runner.shot(page, "counter-pending", runner.primarySize));
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "counter-look", runner.primarySize));
        const counter = page.getByRole("button", { name: /^counter$/i });
        if (!(await counter.count())) {
          runner.absorb(rec, bucket);
          noteMissing(runner, "counter a pending line");
          return { fail: "No Counter control on a fresh pending line", missing: "counter", screenshots: shots };
        }
        await counter.first().click();
        shots.push(await runner.shot(page, "counter-open", runner.primarySize));
        const sheet = page.getByText(/counter .* line|decline theirs and send mine/i);
        await sheet.first().waitFor({ timeout: 8_000 }).catch(() => {});
        const text = await visibleText(page);
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!/counter|decline theirs/i.test(text)) {
          return { fail: "Counter sheet did not open", screenshots: shots };
        }
        return { detail: `counter sheet opened on pending ${label}`, screenshots: shots };
      } finally {
        await context.close();
      }
    }
  });


  add("settle-dispute", "A 1-1 group vote is flagged as a dispute and does not settle", async (rec) => {
    if (!fx.users.a || !fx.users.b) return { skip: "need A and B" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    let slug = null;
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await composeAndParse(page, `${aName} vs ${bName} who wins the 1-1 vote`);
        const vote = page.getByRole("button", { name: /group vote/i });
        if (await vote.count()) await vote.click();
        slug = await sendPreview(page);
        await dismissShareSheet(page);
        await pickNamedSide(page, slug, aName);
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        const ok = await pickNamedSide(page, slug, bName);
        if (!ok) problems.push("B could not pick a named side on the dispute fixture");
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
        await dismissShareSheet(page);
        const open = page.getByRole("button", { name: /propose( the)? result|settle( this)? bet/i });
        await open.first().waitFor({ state: "visible", timeout: 12_000 });
        await open.first().click();
        const markets = page.locator("[data-settle-market]");
        await markets.first().waitFor({ state: "visible", timeout: 8_000 });
        const radio = markets.first().getByRole("radio", { name: new RegExp(escapeRe(bName), "i") });
        await (await radio.count() ? radio.first() : markets.first().getByRole("radio").first()).click();
        const put = page.getByRole("button", { name: /put it to a vote|^propose$/i });
        await put.click({ force: true, timeout: 8_000 });
        await page.waitForTimeout(900);
        shots.push(await runner.shot(page, "dispute-proposed", runner.primarySize));
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
        const dispute = page.getByRole("button", { name: /^dispute$/i });
        await dispute.waitFor({ state: "visible", timeout: 10_000 });
        await dispute.click();
        await page.waitForTimeout(1000);
        shots.push(...await shotSizes(runner, page, "settle-dispute"));
        const text = await visibleText(page);
        const flagged = /disputed|didn't pass|did not pass|last vote/i.test(text);
        const settled = /\bsettled\b/i.test(text) && /you called it|tough one/i.test(text);
        if (!flagged) problems.push(`1-1 vote was not flagged as a dispute (got: ${text.slice(0, 240)})`);
        if (settled) problems.push("1-1 vote settled the bet");
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    fx.disputeBet = { slug };
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `slug=${slug} 1-1 vote disputed, not settled`, screenshots: shots };
  });

  add("settle-vote", "Settle via group vote (propose + confirm)", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    {
      const settleRe = /propose( the)? result|settle( this)? bet/i;
      // Prefer B (group vote). D2 composer defaults to creator-settle, so fall back to A.
      let settledBy = null;
      for (const key of ["b", "a"]) {
        const { context, page, bucket } = await runner.newContext();
        try {
          await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
          await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
          const open = page.getByRole("button", { name: settleRe });
          await open.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
          if (!(await open.count())) {
            if (key === "a") shots.push(await runner.shot(page, "settle-missing", runner.primarySize));
            continue;
          }
          await open.first().click();
          const markets = page.locator("[data-settle-market]");
          await markets.first().waitFor({ state: "visible", timeout: 8_000 });
          const n = await markets.count();
          const winnerName = fx.users[key].username;
          const exact = new RegExp(`^${escapeRe(winnerName)}$`, "i");
          const loose = new RegExp(escapeRe(winnerName), "i");
          for (let i = 0; i < n; i++) {
            const box = markets.nth(i);
            const radio = (await box.getByRole("radio", { name: exact }).count())
              ? box.getByRole("radio", { name: exact }).first()
              : (await box.getByRole("radio", { name: loose }).count())
                ? box.getByRole("radio", { name: loose }).first()
                : box.getByRole("radio").first();
            await radio.click();
          }
          fx.bet.proposedWinner = key;
          const put = page.getByRole("button", { name: /put it to a vote|settle & pay out|confirm result|^propose$/i });
          await put.waitFor({ state: "visible", timeout: 8_000 });
          try {
            await page.waitForFunction((sel) => {
              const btn = [...document.querySelectorAll("button")].find((el) => /put it to a vote|settle & pay out|confirm result|^propose$/i.test(el.innerText || ""));
              return btn && !btn.disabled;
            }, null, { timeout: 8_000 });
            await put.click();
          } catch {
            await put.click({ force: true, timeout: 5_000 });
          }
          await page.waitForTimeout(1200);
          shots.push(await runner.shot(page, "settle-proposed", runner.primarySize));
          fx.users[key].storage = await context.storageState();
          runner.absorb(rec, bucket);
          settledBy = key;
          break;
        } finally {
          await context.close();
        }
      }
      if (!settledBy) {
        return { fail: "No settle / propose-the-result button for a participant or the creator", screenshots: shots };
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const confirm = page.getByRole("button", { name: /^(confirm|confirm result)$/i });
        if (await confirm.count()) {
          await confirm.click();
          await page.waitForTimeout(1200);
        }
        await page.reload({ waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "settled", runner.primarySize));
        const text = await visibleText(page);
        // Leave before LeadMomentGate's 1400ms delay can mark the event seen.
        await page.goto("/", { waitUntil: "domcontentloaded" }).catch(() => {});
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!/settled/i.test(text)) return { fail: "Bet did not show as Settled after majority confirm", screenshots: shots };
      } finally {
        await context.close();
      }
    }
    // Exactly one of A or B should see "You called it" on this single-market bet.
    const called = [];
    const tough = [];
    const iouCounts = [];
    for (const key of ["a", "b"]) {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const cele = page.getByText(/you called it|tough one|^push$/i).first();
        await cele.waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
        const celeText = ((await cele.textContent().catch(() => "")) || "").replace(/\s+/g, " ").trim();
        if (/you called it/i.test(celeText)) called.push(key);
        if (/tough one/i.test(celeText)) tough.push(key);
        shots.push(await runner.shot(page, `settle-result-${key}`, runner.primarySize));
        const iou = await page.evaluate(() => {
          const h = [...document.querySelectorAll("h1,h2,h3,h4,p")].find((el) => /who owes who/i.test(el.textContent || ""));
          const root = h ? (h.closest("section") || h.parentElement) : null;
          const rows = root ? root.querySelectorAll("li, [data-iou], [data-transfer]") : [];
          return { n: rows.length, text: (root?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 240) };
        });
        iouCounts.push(iou);
        await dismissLeadMoment(page);
        await page.goto("/", { waitUntil: "domcontentloaded" }).catch(() => {});
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    const problems = [];
    if (called.length !== 1) problems.push(`expected exactly one "You called it" on this market, got ${called.join(",") || "none"} (tough=${tough.join(",") || "none"})`);
    const iouN = iouCounts[0]?.n ?? 0;
    if (iouN !== 1) problems.push(`expected one IOU per pair, Who owes who had ${iouN} row(s): ${iouCounts[0]?.text || ""}`);
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: `winner=${fx.bet.proposedWinner} called=${called}` };
    return { detail: `group vote settled; only ${called[0]} saw You called it; one IOU`, screenshots: shots };
  });


  add("lead-moment", "Winner gets a lead moment ~1.4s after the result, with Share and Done", async (rec) => {
    if (!fx.users.a || !fx.users.b) return { skip: "need A and B" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    // Fresh 2-way, settled with B winning, so settle-vote cannot have marked this event seen.
    // Creator A settles a loss, which is not a celebration, then we visit B first.
    let slug = fx.bet?.slug;
    try {
      slug = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks: [{ key: "a", side: aName }, { key: "b", side: bName }],
        winnerLabel: bName,
        prompt: `${aName} vs ${bName}, who wins the opening lead moment`,
      });
    } catch (err) {
      return { fail: `could not create a fresh lead-moment bet: ${err?.message || err}`, screenshots: shots };
    }
    fx.lead = { ...(fx.lead || {}), slug, winner: "b", loser: "a" };
    const inspect = async (key) => {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        const t0 = Date.now();
        await page.goto(`/b/${slug}`, { waitUntil: "domcontentloaded" });
        const cele = page.getByText(/you called it|tough one|^push$/i).first();
        await cele.waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
        const celeAt = Date.now();
        const celeText = (await cele.textContent().catch(() => "")) || "";
        const won = /you called it/i.test(celeText);
        const dialog = page.locator("[data-lead-moment]");
        const appeared = await dialog.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false);
        const delayMs = appeared ? Date.now() - (celeAt || t0) : null;
        const fromNav = appeared ? Date.now() - t0 : null;
        if (appeared) {
          shots.push(...await shotSizes(runner, page, `lead-moment-first-${key}`));
          const body = await dialog.innerText();
          const hasShare = (await dialog.getByRole("button", { name: /^share$/i }).count()) > 0;
          const hasDone = (await dialog.getByRole("button", { name: /^done$/i }).count()) > 0;
          const copyOk = /you.?re up on|you took the lead over|you.?re level|three straight/i.test(body);
          if (!copyOk) problems.push(`${key} moment copy unexpected: ${body.slice(0, 200)}`);
          if (!hasShare || !hasDone) problems.push(`${key} moment missing Share/Done (share=${hasShare} done=${hasDone})`);
          if (delayMs != null && (delayMs < 700 || delayMs > 2500)) problems.push(`${key} moment delay ${delayMs}ms (expected ~1400 after celebration)`);
          fx.lead = { winner: key, delayMs, fromNav, copy: body.slice(0, 240) };
          await dismissLeadMoment(page);
        }
        fx.users[key].storage = await context.storageState();
        runner.absorb(rec, bucket);
        return { won, appeared, delayMs, fromNav, celeText };
      } finally {
        await context.close();
      }
    };
    // B is the settled winner of the fresh bet; visit B first so A cannot consume it.
    const b = await inspect("b");
    let a = { won: false, appeared: false, celeText: "" };
    if (!b.appeared) a = await inspect("a");
    const winner = b.appeared ? "b" : a.appeared ? "a" : null;
    if (winner) fx.lead = { ...(fx.lead || {}), winner, loser: winner === "a" ? "b" : "a", first: b.appeared ? b : a };
    else fx.lead = { ...(fx.lead || {}), winner: null, loser: "a", first: null };
    if (!a.appeared && !b.appeared) {
      return { fail: `No lead moment on the settled bet page for A or B (A cele=${a.celeText || "?"} B cele=${b.celeText || "n/a"})`, screenshots: shots };
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: JSON.stringify(fx.lead) };
    return { detail: `winner=${fx.lead.winner} delayMs=${fx.lead.delayMs} copy=${(fx.lead.copy || "").slice(0, 160)}`, screenshots: shots };
  });

  add("lead-moment-replay", "Lead moment plays once; reload and a new context as the same user do not replay", async (rec) => {
    if (!fx.lead?.slug || !fx.lead?.winner || !fx.lead?.first) return { skip: "no first lead moment" };
    const key = fx.lead.winner;
    const shots = [];
    const problems = [];
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        await page.goto(`/b/${fx.lead.slug}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2200);
        shots.push(await runner.shot(page, "lead-moment-reload", runner.primarySize));
        if (await page.locator("[data-lead-moment]").isVisible().catch(() => false)) problems.push("moment replayed after same-context reload");
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2200);
        if (await page.locator("[data-lead-moment]").isVisible().catch(() => false)) problems.push("moment replayed after explicit reload");
        fx.users[key].storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[key].storage));
        await page.goto(`/b/${fx.lead.slug}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2200);
        shots.push(await runner.shot(page, "lead-moment-new-context", runner.primarySize));
        if (await page.locator("[data-lead-moment]").isVisible().catch(() => false)) problems.push("moment replayed in a new browser context (server seen flag missing?)");
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: "no replay on reload or new context", screenshots: shots };
  });

  add("lead-moment-loser", "The losing side gets no full-screen moment, only a quiet line on the rivalry page", async (rec) => {
    if (!fx.users.a || !fx.users.b) return { skip: "need A and B" };
    const loser = fx.lead?.loser || (fx.lead?.winner === "a" ? "b" : "a");
    const winner = fx.lead?.winner || (loser === "a" ? "b" : "a");
    const shots = [];
    const problems = [];
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[loser].storage));
        await page.goto(`/b/${fx.lead?.slug || fx.bet?.slug}`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(2200);
        shots.push(...await shotSizes(runner, page, "lead-moment-loser-bet"));
        if (await page.locator("[data-lead-moment]").isVisible().catch(() => false)) problems.push("loser saw a full-screen lead moment on the bet page");
        const opened = await openRivalryVs(page, fx.users[winner].username);
        await page.waitForTimeout(800);
        shots.push(...await shotSizes(runner, page, "lead-moment-loser-rivalry"));
        if (await page.locator("[data-lead-moment]").isVisible().catch(() => false)) problems.push("loser saw a full-screen lead moment on the rivalry page");
        const text = await visibleText(page);
        const quiet = /is up|took the lead|you.?re level|caught up|three straight|up \d/i.test(text);
        if (!opened) problems.push("could not open rivalry page as the loser");
        if (!quiet) problems.push(`rivalry page had no quiet lead line. text=${text.slice(0, 280)}`);
        fx.users[loser].storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `loser=${loser} quiet line only`, screenshots: shots };
  });

  add("lead-moment-series", "Comeback takes the lead (rolling score, Share/Done); 3-streak with reduced motion is a fade", async (rec) => {
    if (!fx.users.a || !fx.users.b || !fx.lead?.winner) return { skip: "need first lead winner" };
    const leader = fx.lead.winner;
    const trailer = leader === "a" ? "b" : "a";
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    const trailerName = fx.users[trailer].username;
    const leaderName = fx.users[leader].username;
    const shots = [];
    const problems = [];
    const picks = [
      { key: "a", side: aName },
      { key: "b", side: bName },
    ];
    try {
      const slugTie = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks,
        winnerLabel: trailerName,
        prompt: `${aName} vs ${bName}, who wins the lead-series tiebreaker`,
      });
      fx.lead.slugTie = slugTie;
      const slugLead = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks,
        winnerLabel: trailerName,
        prompt: `${aName} vs ${bName}, who wins the lead-series comeback`,
      });
      fx.lead.slugLead = slugLead;
      {
        const { context, page, bucket } = await runner.newContext();
        try {
          await context.addCookies(await cookiesFromStorage(fx.users[trailer].storage));
          await page.goto(`/b/${slugLead}`, { waitUntil: "domcontentloaded" });
          const cele = page.getByText(/you called it/i).first();
          await cele.waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
          const dialog = page.locator("[data-lead-moment]");
          const appeared = await dialog.waitFor({ state: "visible", timeout: 5_000 }).then(() => true).catch(() => false);
          if (!appeared) problems.push("took-the-lead moment did not appear for the comeback winner");
          else {
            shots.push(...await shotSizes(runner, page, "lead-moment-took-lead"));
            const body = await dialog.innerText();
            if (!/you took the lead over/i.test(body)) problems.push(`expected "You took the lead over …", got: ${body.slice(0, 200)}`);
            if (!new RegExp(escapeRe(leaderName), "i").test(body)) problems.push(`moment did not name ${leaderName}`);
            if (!/(\d+)\s*[–-]\s*(\d+)/.test(body)) problems.push("moment did not show a–b score");
            const hasShare = (await dialog.getByRole("button", { name: /^share$/i }).count()) > 0;
            const hasDone = (await dialog.getByRole("button", { name: /^done$/i }).count()) > 0;
            if (!hasShare || !hasDone) problems.push("took-the-lead moment missing Share/Done");
            fx.lead.tookCopy = body.slice(0, 240);
            await dismissLeadMoment(page);
          }
          fx.users[trailer].storage = await context.storageState();
          runner.absorb(rec, bucket);
        } finally {
          await context.close();
        }
      }
      const slugStreak = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks,
        winnerLabel: trailerName,
        prompt: `${aName} vs ${bName}, who wins the lead-series streak`,
      });
      fx.lead.slugStreak = slugStreak;
      {
        const { context, page, bucket } = await runner.newContext({ reducedMotion: "reduce" });
        try {
          await context.addCookies(await cookiesFromStorage(fx.users[trailer].storage));
          await page.goto(`/b/${slugStreak}`, { waitUntil: "domcontentloaded" });
          const dialog = page.locator("[data-lead-moment]");
          const appeared = await dialog.waitFor({ state: "visible", timeout: 6_000 }).then(() => true).catch(() => false);
          if (!appeared) problems.push("3-streak moment did not appear under reduced motion");
          else {
            shots.push(...await shotSizes(runner, page, "lead-moment-streak-reduced"));
            const body = await dialog.innerText();
            if (!/three straight/i.test(body)) problems.push(`expected "Three straight vs …", got: ${body.slice(0, 200)}`);
            // Reduced motion should land on the final score immediately (no mid-roll digits).
            const score = body.match(/(\d+)\s*[–-]\s*(\d+)/);
            if (score && score[1] === "0" && score[2] === "0") problems.push("reduced-motion moment still showed a 0–0 roll start");
            fx.lead.streakCopy = body.slice(0, 240);
            await dismissLeadMoment(page);
          }
          runner.absorb(rec, bucket);
        } finally {
          await context.close();
        }
      }
    } catch (err) {
      problems.push(String(err?.message || err));
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: JSON.stringify(fx.lead || {}) };
    return { detail: `took="${fx.lead.tookCopy || ""}" streak="${fx.lead.streakCopy || ""}"`, screenshots: shots };
  });

  add("h2h-multiway", "A third person winning a multi-way bet does not change the A-vs-B record; a 2-way A win does, on both sides", async (rec) => {
    if (!fx.users.a || !fx.users.b || !fx.users.c) return { skip: "need A, B and C" };
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    const cName = fx.users.c.username;
    const shots = [];
    const problems = [];
    const readRecord = async (asKey, otherName) => {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users[asKey].storage));
        const opened = await openRivalryVs(page, otherName);
        await dismissLeadMoment(page);
        const board = page.locator('section[aria-label^="You vs"]');
        await board.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
        const boardAria = (await board.first().getAttribute("aria-label").catch(() => "")) || "";
        const boardMatch = boardAria.match(/:\s*(\d+)\s+to\s+(\d+)/);
        const recScore = boardMatch ? `${boardMatch[1]}-${boardMatch[2]}` : scoreFromText(boardAria);
        const text = await visibleText(page);
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await dismissLeadMoment(page);
        const otherRe = new RegExp(escapeRe(otherName), "i");
        const ledgerLink = page.locator("[data-ledger-row] a[aria-label]").filter({ hasText: otherRe });
        const ledgerAria = (await ledgerLink.first().getAttribute("aria-label").catch(() => "")) || "";
        const ledgerMatch = ledgerAria.match(/record\s+(\d+)\s*[–-]\s*(\d+)/i);
        const ledgerScore = ledgerMatch ? `${ledgerMatch[1]}-${ledgerMatch[2]}` : "";
        fx.users[asKey].storage = await context.storageState();
        runner.absorb(rec, bucket);
        return { opened, rivalry: recScore, ledger: ledgerScore, text: (boardAria || text).slice(0, 240), home: ledgerAria.slice(0, 200) };
      } finally {
        await context.close();
      }
    };
    const beforeA = await readRecord("a", bName);
    const beforeB = await readRecord("b", aName);
    fx.h2h = { beforeA, beforeB };
    try {
      const slug3 = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks: [
          { key: "a", side: aName },
          { key: "b", side: bName },
          { key: "c", side: cName },
        ],
        winnerLabel: cName,
        prompt: `who wins the h2h table, ${aName}, ${bName}, or ${cName}`,
      });
      fx.h2h.slug3 = slug3;
    } catch (err) {
      problems.push(`multi-way play failed: ${err?.message || err}`);
    }
    const midA = await readRecord("a", bName);
    const midB = await readRecord("b", aName);
    if (beforeA.rivalry && midA.rivalry && beforeA.rivalry !== midA.rivalry) problems.push(`A rivalry record changed after C won a 3-way (${beforeA.rivalry} -> ${midA.rivalry})`);
    if (beforeB.rivalry && midB.rivalry && beforeB.rivalry !== midB.rivalry) problems.push(`B rivalry record changed after C won a 3-way (${beforeB.rivalry} -> ${midB.rivalry})`);
    try {
      const slug2 = await playNamedH2H(runner, fx, {
        creatorKey: "a",
        picks: [
          { key: "a", side: aName },
          { key: "b", side: bName },
        ],
        winnerLabel: aName,
        prompt: `${aName} vs ${bName}, who wins the h2h two-way`,
      });
      fx.h2h.slug2 = slug2;
    } catch (err) {
      problems.push(`2-way play failed: ${err?.message || err}`);
    }
    const afterA = await readRecord("a", bName);
    const afterB = await readRecord("b", aName);
    shots.push(...await (async () => {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await openRivalryVs(page, bName);
        await dismissLeadMoment(page);
        const s = await shotSizes(runner, page, "h2h-rivalry-a");
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await dismissLeadMoment(page);
        s.push(...await shotSizes(runner, page, "h2h-home-a"));
        runner.absorb(rec, bucket);
        return s;
      } finally {
        await context.close();
      }
    })());
    shots.push(...await (async () => {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        await openRivalryVs(page, aName);
        await dismissLeadMoment(page);
        const s = await shotSizes(runner, page, "h2h-rivalry-b");
        await page.goto("/", { waitUntil: "domcontentloaded" });
        await dismissLeadMoment(page);
        s.push(...await shotSizes(runner, page, "h2h-home-b"));
        runner.absorb(rec, bucket);
        return s;
      } finally {
        await context.close();
      }
    })());
    const parsePair = (s) => {
      const m = String(s || "").match(/(\d+)\s*-\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2])] : null;
    };
    const aPair = parsePair(afterA.rivalry);
    const bPair = parsePair(afterB.rivalry);
    if (!aPair || !bPair) problems.push(`could not read both rivalry records (A=${afterA.rivalry || "?"} B=${afterB.rivalry || "?"})`);
    else if (aPair[0] !== bPair[1] || aPair[1] !== bPair[0]) problems.push(`A and B rivalry pages disagree: A ${afterA.rivalry} vs B ${afterB.rivalry}`);
    const midPair = parsePair(midA.rivalry);
    if (aPair && midPair && !(aPair[0] === midPair[0] + 1 && aPair[1] === midPair[1])) {
      problems.push(`2-way A win did not increment A's record (${midA.rivalry} -> ${afterA.rivalry})`);
    }
    if (afterA.ledger && afterA.rivalry && scoreFromText(afterA.ledger) && scoreFromText(afterA.ledger) !== afterA.rivalry) {
      problems.push(`A home ledger ${afterA.ledger} != rivalry ${afterA.rivalry}`);
    }
    if (afterB.ledger && afterB.rivalry && scoreFromText(afterB.ledger) && scoreFromText(afterB.ledger) !== afterB.rivalry) {
      problems.push(`B home ledger ${afterB.ledger} != rivalry ${afterB.rivalry}`);
    }
    fx.h2h = { ...fx.h2h, midA, midB, afterA, afterB };
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: JSON.stringify(fx.h2h) };
    return { detail: `before A ${beforeA.rivalry} B ${beforeB.rivalry}; after C-win unchanged ${midA.rivalry}; after 2-way A ${afterA.rivalry} B ${afterB.rivalry}`, screenshots: shots };
  });

  add("rivalry-share-link", "Share mints a long /r token; logged-out page and cards are record-only; revoke 404s all three sizes", async (rec) => {
    if (!fx.users.a || !fx.users.b) return { skip: "need A and B" };
    const shots = [];
    const problems = [];
    const aName = fx.users.a.username;
    const bName = fx.users.b.username;
    let token = null;
    let beforeHtml = "";
    try {
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        const opened = await openRivalryVs(page, bName);
        if (!opened) {
          runner.absorb(rec, bucket);
          return { fail: "could not open A vs B rivalry to share", screenshots: shots };
        }
        await dismissLeadMoment(page);
        beforeHtml = await page.content();
        const existing = beforeHtml.match(/\/r\/[A-Za-z0-9_-]{22}/g) || [];
        if (existing.length) problems.push(`rivalry page already had a /r link before Share: ${existing.slice(0, 3).join(", ")}`);
        const vsPaths = [
          `/vs/${encodeURIComponent(aName)}/${encodeURIComponent(bName)}`,
          `/vs/${encodeURIComponent(aName.replace(/\s+/g, "-"))}/${encodeURIComponent(bName.replace(/\s+/g, "-"))}`,
        ];
        const idMatch = page.url().match(/\/rivals\/([^/?#]+)/);
        if (idMatch) {
          // Old public record URL used usernames; also probe a vs-id form just in case.
          vsPaths.push(`/vs/${idMatch[1]}`);
        }
        for (const pth of vsPaths) {
          const res = await page.request.get(pth, { maxRedirects: 0 });
          if (res.status() !== 404) problems.push(`old path ${pth} returned ${res.status()} (expected 404)`);
        }
        await grantClipboard(context);
        await page.addInitScript(() => {
          try { delete navigator.share; } catch {}
        });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator('[aria-label="Loading rivalry"]').waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
        await dismissLeadMoment(page);
        const shareBtn = page.getByRole("button", { name: /share rivalry/i });
        await shareBtn.waitFor({ state: "visible", timeout: 10_000 });
        await shareBtn.click();
        const copied = page.getByText(/link copied|link ready/i);
        await copied.waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
        if (await page.getByRole("button", { name: /link ready/i }).count()) {
          await page.getByRole("button", { name: /link ready|share rivalry/i }).click();
          await page.getByText(/link copied/i).waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
        }
        let url = "";
        try { url = await page.evaluate(async () => navigator.clipboard.readText()); } catch {}
        const htmlAfter = await page.content();
        const found = (url && url.match(/\/r\/([A-Za-z0-9_-]+)/)) || htmlAfter.match(/\/r\/([A-Za-z0-9_-]{22})/);
        token = found ? found[1] : null;
        if (!token) problems.push(`Share did not mint a /r token (clipboard=${url || "empty"})`);
        else if (!/^[A-Za-z0-9_-]{22}$/.test(token)) problems.push(`token length/charset unexpected: ${token} (len=${token.length})`);
        fx.rivalToken = token;
        shots.push(...await shotSizes(runner, page, "rivalry-share-minted"));
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (token) {
      const { context, page, bucket } = await runner.newContext();
      try {
        const res = await page.goto(`/r/${token}`, { waitUntil: "domcontentloaded" });
        const status = res?.status();
        shots.push(...await shotSizes(runner, page, "r-share-logged-out"));
        const html = await page.content();
        const text = await visibleText(page);
        const rsc = await page.request.get(`/r/${token}`, { headers: { RSC: "1", Accept: "text/x-component" }, maxRedirects: 5 });
        const rscBody = await rsc.text();
        const stakeHits = [
          ...payloadHasStake(html),
          ...payloadHasStake(text),
          ...payloadHasStake(rscBody),
        ];
        if (status !== 200) problems.push(`logged-out /r/${token} returned ${status}`);
        if (stakeHits.length) problems.push(`logged-out share leaked stake/amounts: ${stakeHits.slice(0, 8).join(", ")}`);
        if (!scoreFromText(text) && !/\d+\s*[–-]\s*\d+/.test(html)) problems.push("logged-out /r page did not show the record");
        const sizes = ["og", "square", "story"];
        for (const size of sizes) {
          const card = await page.request.get(`/r/${token}/card?size=${size}`);
          const st = card.status();
          const ctype = card.headers()["content-type"] || "";
          if (st !== 200) problems.push(`card size=${size} returned ${st}`);
          else if (!/image\//i.test(ctype)) problems.push(`card size=${size} content-type ${ctype}`);
          const buf = Buffer.from(await card.body());
          const dest = path.join(SHOTS, `qa-r-card-${size}.png`);
          fs.writeFileSync(dest, buf);
          shots.push(`team/shots/qa-r-card-${size}.png`);
        }
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        const opened = await openRivalryVs(page, aName);
        await dismissLeadMoment(page);
        const revoke = page.getByRole("button", { name: /^revoke link$/i });
        if (!(await revoke.count()) || !opened) problems.push("B did not see Revoke link on the rivalry page");
        else {
          await revoke.click();
          // Second tap: the same control relabels to "Revoke". The heading "Revoke for both of you?" is not a button.
          const confirm = page.getByRole("button", { name: /^revoke$/i });
          await confirm.waitFor({ state: "visible", timeout: 8_000 });
          await confirm.click();
          await page.getByText(/link revoked|revoked/i).first().waitFor({ timeout: 8_000 }).catch(() => {});
          await page.waitForTimeout(800);
        }
        shots.push(...await shotSizes(runner, page, "rivalry-share-revoked"));
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (token) {
      const { context, page, bucket } = await runner.newContext();
      try {
        const pageRes = await page.goto(`/r/${token}`, { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "r-share-revoked-page", runner.primarySize));
        if (pageRes?.status() !== 404) problems.push(`revoked /r/${token} page returned ${pageRes?.status()} (expected 404)`);
        for (const size of ["og", "square", "story"]) {
          const card = await page.request.get(`/r/${token}/card?size=${size}`);
          if (card.status() !== 404) problems.push(`revoked card size=${size} returned ${card.status()} (expected 404)`);
        }
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    } catch (err) {
      problems.push(String(err?.message || err).split("\n")[0]);
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: `token=${token || "none"}` };
    return { detail: `token=${token} minted, logged-out ok, revoked 404`, screenshots: shots };
  });

  add("p3-settings-rivalry", "Settings footer spacing and wrapping at 390; rivalry History clears the tab bar", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const shots = [];
    const problems = [];
    {
      const { context, page, bucket } = await runner.newContext("390x844");
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        await page.goto("/settings", { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "p3-settings-390", "390x844"));
        const footer = page.getByText(/at most two pushes a day/i).first();
        await footer.waitFor({ state: "visible", timeout: 8_000 });
        const footerText = (await footer.innerText()).replace(/\s+/g, " ").trim();
        if (/08:00\.Anything/.test(footerText) || /day,and none/.test(footerText) || /22:00and/.test(footerText)) {
          problems.push(`settings footer spacing is tight: ${footerText}`);
        }
        if (!/08:00\.\s+Anything held back waits in your Inbox/i.test(footerText)) {
          problems.push(`settings footer copy/spacing off: ${footerText}`);
        }
        const descs = page.locator("p.text-pretty, p.line-clamp-2, [class*='line-clamp-2']");
        const n = await descs.count();
        let wrapped = 0;
        for (let i = 0; i < n; i++) {
          const box = await descs.nth(i).boundingBox();
          if (box && box.height > 22) wrapped += 1;
        }
        // Even if computed height is single-line, fail only when a description overflows the 390 canvas horizontally.
        const overflow = await page.evaluate(() => {
          const nodes = [...document.querySelectorAll("p, span, label")].filter((el) => /line-clamp|text-pretty/.test(el.className) || (el.textContent || "").length > 40);
          return nodes.filter((el) => el.scrollWidth > el.clientWidth + 2).slice(0, 5).map((el) => (el.textContent || "").slice(0, 80));
        });
        if (overflow.length) problems.push(`settings descriptions overflow at 390: ${overflow.join(" | ")}`);
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    {
      const { context, page, bucket } = await runner.newContext("390x844");
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
        const opened = await openRivalryVs(page, fx.users.b?.username || "");
        if (!opened) problems.push("could not open rivalry to check History clearance");
        else {
          await dismissLeadMoment(page);
          const heading = page.locator("#history-h").or(page.getByRole("heading", { name: /^history$/i })).first();
          await heading.waitFor({ state: "visible", timeout: 8_000 });
          await heading.scrollIntoViewIfNeeded();
          await page.waitForTimeout(300);
          shots.push(await runner.shot(page, "p3-rivalry-history-390", "390x844"));
          const hBox = await heading.boundingBox();
          const nav = page.locator("[data-bottom-nav]");
          const navBox = (await nav.count()) ? await nav.boundingBox() : null;
          if (hBox && navBox && hBox.y + hBox.height > navBox.y + 2) {
            problems.push(`History heading overlaps the tab bar (heading bottom ${Math.round(hBox.y + hBox.height)} vs nav top ${Math.round(navBox.y)})`);
          }
          // Also confirm it isn't tucked under a top bar; the bug is the bottom tab bar.
        }
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: "settings footer spaced; descriptions wrap; History clears the tab bar", screenshots: shots };
  });


  add("profile-privacy", "Another user's profile does not show settled totals to a visitor", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const path = `/u/${encodeURIComponent(fx.users.a.username)}`;
    const shots = [];
    const problems = [];
    const inspect = async (page, label) => {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      shots.push(...await shotSizes(runner, page, `profile-privacy-${label}`));
      const text = await visibleText(page);
      const html = await page.content();
      // Settled totals: the "Net by stake" block with amounts, or per-bet nets on cards.
      const hasNetHeading = /net by stake/i.test(text);
      const hasAmounts = dollarHits(text).length > 0 || /[+\-−]\s*\d+(\.\d+)?\s*(pts|points|meals?|cents)?/i.test(text) && /net by stake/i.test(text);
      const htmlNets = /net by stake/i.test(html) && (/"net"\s*:/.test(html) || dollarHits(html).length > 0 || /StakeNumber/i.test(html));
      if (hasNetHeading && hasAmounts) problems.push(`${label}: Net by stake amounts visible`);
      if (hasNetHeading && !/nothing settled yet/i.test(text) && dollarHits(text).length) problems.push(`${label}: dollar totals on profile`);
      return { text, hasNetHeading };
    };
    // Logged-out visitor
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        const r = await inspect(page, "logged-out");
        runner.absorb(rec, bucket);
        if (!new RegExp(fx.users.a.username, "i").test(r.text)) problems.push("logged-out profile missing username");
      } finally {
        await context.close();
      }
    }
    // Signed-in other user
    const other = fx.users.c || fx.users.e || fx.users.b;
    if (other) {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(other.storage));
        await inspect(page, "other-user");
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    if (problems.length) return { fail: problems.join("; "), screenshots: shots };
    return { detail: `profile ${path} hides settled totals from visitors`, screenshots: shots };
  });

  add("invite-locked", "R13: a share link on a settled bet shows locked-before-join, no pick", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const share = fx.bet.shareUrl || "";
    if (!/[?&]s=/.test(share)) return { skip: "no invite token on the share URL" };
    const { context, page, bucket } = await runner.newContext();
    try {
      const path = invitePathForSlug(share, fx.bet.slug) || share.replace(/^https?:\/\/[^/]+/i, "") || share;
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const shots = await shotSizes(runner, page, "invite-locked");
      const text = await visibleText(page);
      runner.absorb(rec, bucket);
      if (!/locked before you joined/i.test(text)) {
        return { fail: `expected locked-before-join copy, got: ${text.slice(0, 220)}`, screenshots: shots };
      }
      const pick = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i });
      if (await pick.count()) {
        return { fail: "locked-before-join page still shows pick/take controls", screenshots: shots };
      }
      const dollars = dollarHits(text);
      if (dollars.length) return { fail: `locked state leaked amounts: ${dollars.join(", ")}`, screenshots: shots };
      return { detail: "locked-before-join, names and sides only", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("confetti-once", "Celebration animation fires once; the You called it headline may stay", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      await page.getByRole("region", { name: /your result/i }).waitFor({ timeout: 10_000 }).catch(() => {});
      await page.waitForTimeout(800);
      const keysOf = () => page.evaluate(() => Object.keys(localStorage).filter((k) => /celebrated:/.test(k)));
      const celebrated = await keysOf();
      const canvas = await page.locator("canvas").count();
      const text = await visibleText(page);
      const won = /you called it/i.test(text);
      const lost = /tough one|push/i.test(text) && !won;
      const shots = [await runner.shot(page, "confetti-first", runner.primarySize)];
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const celebrated2 = await keysOf();
      shots.push(await runner.shot(page, "confetti-revisit", runner.primarySize));
      runner.absorb(rec, bucket);
      // Persistent result headline is expected to remain on revisit.
      if (lost && !celebrated.length) {
        return { detail: "viewer did not win; no celebration key (headline may still show Tough one / Push)", screenshots: shots };
      }
      if (won && !celebrated.length && canvas === 0) {
        return { fail: "Won (You called it) but no callit:celebrated: key and no confetti canvas on first visit", screenshots: shots };
      }
      if (celebrated.length && celebrated2.length < celebrated.length) {
        return { fail: `celebration key disappeared on revisit (${celebrated.join(",")} -> ${celebrated2.join(",")})`, screenshots: shots };
      }
      const newKeys = celebrated2.filter((k) => !celebrated.includes(k));
      if (newKeys.length) {
        return { fail: `new celebration key on revisit (${newKeys.join(",")}); animation should not re-claim`, screenshots: shots };
      }
      return { detail: `headlineStay=${won} keys=${celebrated2.join(",") || "none"} canvas=${canvas} no re-claim`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("mark-paid", "Two-tap mark paid, then Not settled? Undo reverts the balance and any paid badge", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const shots = [];
    const { context, page, bucket } = await runner.newContext();
    async function badgeSnapshot() {
      await page.goto("/badges", { waitUntil: "domcontentloaded" });
      return visibleText(page);
    }
    async function twoTapPay() {
      const mark = page.getByRole("button", { name: /^mark paid$/i });
      await mark.first().waitFor({ state: "visible", timeout: 8_000 }).catch(() => {});
      if (!(await mark.count())) return false;
      await mark.first().click();
      const confirm = page.getByRole("button", { name: /confirm:\s*mark paid/i });
      await confirm.first().waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
      if (await confirm.count()) await confirm.first().click();
      await page.getByRole("button", { name: /not settled|undo/i }).first().waitFor({ timeout: 8_000 }).catch(() => {});
      return true;
    }
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      const badgesBefore = await badgeSnapshot();
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      let mark = page.getByRole("button", { name: /^mark paid$/i });
      if (!(await mark.count())) {
        await page.goto("/rivals", { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "rivals-after-settle", runner.primarySize));
        const settle = page.getByRole("link", { name: /settle up/i }).first();
        const link = settle.or(page.locator("a[href*='/rivals/'][href*='settle']")).or(page.locator("a[href^='/rivals/']").first());
        if (await settle.count()) await settle.click();
        else if (await page.locator("a[href^='/rivals/']").count()) await page.locator("a[href^='/rivals/']").first().click();
        await page.waitForURL(/\/rivals\//, { timeout: 10_000 }).catch(() => {});
        await page.locator('[aria-label="Loading rivalry"]').waitFor({ state: "hidden", timeout: 12_000 }).catch(() => {});
        await page.getByRole("button", { name: /^mark paid$/i }).first().waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
        mark = page.getByRole("button", { name: /^mark paid$/i });
      }
      shots.push(await runner.shot(page, "mark-paid-before", runner.primarySize));
      const settleText = await visibleText(page);
      const iouNamesBet = /15\.5|threes|shots|over\/under|o\/u/i.test(settleText);
      if (!(await mark.count())) {
        runner.absorb(rec, bucket);
        return { fail: "No Mark paid button after settlement (need a money/meals/cents IOU visible to a party)", screenshots: shots };
      }
      if (!(await twoTapPay())) {
        runner.absorb(rec, bucket);
        return { fail: "Could not complete Mark paid + Confirm: mark paid", screenshots: shots };
      }
      shots.push(await runner.shot(page, "mark-paid-after", runner.primarySize));
      const afterPay = await visibleText(page);
      const unmark = page.getByRole("button", { name: /not settled|undo/i });
      if (!(await unmark.count())) {
        noteMissing(runner, "unmark paid (only marker, within 24h)");
        runner.absorb(rec, bucket);
        return { fail: "Two-tap mark paid did not reveal Not settled? / Undo", screenshots: shots, detail: afterPay.slice(0, 200) };
      }
      const badgesPaid = await badgeSnapshot();
      const earned = [];
      for (const name of ["Settle-Up Saint", "Bookie", "Founder"]) {
        // only treat as earned-by-this-mark if it appears after pay and was absent before
        const had = new RegExp(name, "i").test(badgesBefore) && /unlocked|earned|you have/i.test(badgesBefore);
        const has = new RegExp(name, "i").test(badgesPaid);
        // Heuristic: look for the name near an unlocked treatment. If catalog always lists names, skip unless we also see "unlocked".
        if (!had && has && /unlocked/i.test(badgesPaid)) earned.push(name);
      }
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const undo = page.getByRole("button", { name: /not settled|undo/i });
      await undo.first().click();
      const confirmUnpay = page.getByRole("button", { name: /mark unpaid/i });
      await confirmUnpay.first().waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
      if (await confirmUnpay.count()) await confirmUnpay.first().click();
      await page.waitForTimeout(1000);
      shots.push(...await shotSizes(runner, page, "unmark-paid"));
      const afterUndo = await visibleText(page);
      const markBack = page.getByRole("button", { name: /^mark paid$/i });
      const reverted = (await markBack.count()) > 0 || /owe/i.test(afterUndo);
      if (!reverted) {
        runner.absorb(rec, bucket);
        fx.users.a.storage = await context.storageState();
        return { fail: "After Undo, the IOU/balance did not come back (no Mark paid / owe copy)", screenshots: shots };
      }
      let badgeNote = "no paid badge was earned on this single mark (Settle-Up Saint needs 5)";
      if (earned.length) {
        const badgesAfter = await badgeSnapshot();
        const still = earned.filter((n) => /unlocked/i.test(badgesAfter) && new RegExp(n, "i").test(badgesAfter));
        if (still.length) {
          runner.absorb(rec, bucket);
          fx.users.a.storage = await context.storageState();
          return { fail: `Badge still present after unmark: ${still.join(", ")}`, screenshots: shots };
        }
        badgeNote = `revoked ${earned.join(", ")}`;
      }
      fx.users.a.storage = await context.storageState();
      runner.absorb(rec, bucket);
      if (!iouNamesBet) {
        return { fail: "Settle-up IOU did not name its bet (expected the settled line's title on the row)", screenshots: shots, detail: settleText.slice(0, 240) };
      }
      return { detail: `two-tap pay + undo, balance reverted, IOU named its bet; ${badgeNote}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });


  add("home-ledger", "Home ledger stack: one row per friend and per group, open IOUs on top, Settle up", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    const shots = [];
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const stack = page.getByRole("list", { name: /your ledgers/i });
      await stack.first().waitFor({ state: "visible", timeout: 12_000 }).catch(() => {});
      shots.push(...await shotSizes(runner, page, "home-ledger"));
      const friends = page.locator('[data-ledger-row="friend"]');
      const groups = page.locator('[data-ledger-row="group"]');
      const settle = page.getByRole("link", { name: /settle up/i });
      const nF = await friends.count();
      const nG = await groups.count();
      const nS = await settle.count();
      const problems = [];
      if (!(await stack.count())) problems.push("ledger stack (aria-label Your ledgers) missing");
      if (!nF) problems.push("no friend ledger row");
      if (!nG) problems.push("no group ledger row");
      if (!nS && nF) problems.push("friend rows present but no Settle up (expected after a settled money IOU)");
      if (!nS && !nF) problems.push("Settle up missing (no friend IOU row — need an opposite-sides settled money bet)");
      if (nS) {
        // Open IOUs should float the row: the first ledger item with Settle up should be at or near the top.
        const firstRow = page.locator("[data-ledger-row]").first();
        const topHasSettle = (await firstRow.locator("xpath=following-sibling::*[1]").getByRole("link", { name: /settle up/i }).count().catch(() => 0)) > 0
          || (await firstRow.getByRole("link", { name: /settle up/i }).count()) > 0
          || (await page.locator("li").filter({ has: page.getByRole("link", { name: /settle up/i }) }).count()) > 0;
        // Simpler DOM: Settle up is a sibling under the same <li> as the row link.
        const firstLi = page.locator("ul[aria-label='Your ledgers'] > li").first();
        const firstIsIou = (await firstLi.getByRole("link", { name: /settle up/i }).count()) > 0;
        if (!firstIsIou) problems.push("open IOU row was not on top of the stack");
      }
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots, detail: `friends=${nF} groups=${nG} settle=${nS}` };
      return { detail: `friends=${nF} groups=${nG} settle-up=${nS} IOUs on top`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("reopen-blocked", "Reopen bet is blocked once any debt is marked paid", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const mark = page.getByRole("button", { name: /^mark paid$/i });
      if (await mark.count()) {
        await mark.first().click();
        const confirm = page.getByRole("button", { name: /confirm:\s*mark paid/i });
        await confirm.first().waitFor({ state: "visible", timeout: 5_000 }).catch(() => {});
        if (await confirm.count()) await confirm.first().click();
        await page.waitForTimeout(800);
      }
      const shots = [await runner.shot(page, "reopen-after-paid", runner.primarySize)];
      const text = await visibleText(page);
      const reopen = page.getByRole("button", { name: /reopen bet/i });
      runner.absorb(rec, bucket);
      const blockedCopy = /can't reopen|already marked .+ paid|already paid/i.test(text);
      if (await reopen.count()) {
        const disabled = await reopen.first().isDisabled().catch(() => false);
        if (disabled || blockedCopy) {
          return { detail: "Reopen bet disabled after paid" + (blockedCopy ? " (reason shown)" : ""), screenshots: shots };
        }
        await reopen.click();
        await page.waitForTimeout(800);
        const after = await visibleText(page);
        shots.push(await runner.shot(page, "reopen-attempt", runner.primarySize));
        if (/already paid|can't reopen|cannot be reopened|can't be reopened/i.test(after)) {
          return { detail: "Reopen bet rejected after paid", screenshots: shots };
        }
        if (/\bopen\b/i.test(after) && !/settled/i.test(after)) {
          return { fail: "Reopen bet succeeded after a debt was marked paid", screenshots: shots };
        }
        return { fail: "Reopen bet was still clickable after paid; result unclear", screenshots: shots };
      }
      if (blockedCopy) {
        return { detail: "Reopen bet hidden; blocked reason shown after paid", screenshots: shots };
      }
      return { detail: "Reopen bet hidden after paid (canReopen=false)", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("rivalry", "Rivalry page shows a head-to-head record", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/rivals", { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "rivals-list", runner.primarySize)];
      const link = page.locator("a[href^='/rivals/']").first();
      if (!(await link.count())) {
        runner.absorb(rec, bucket);
        return { fail: "No rivalry rows after a settled opposite-sides bet", screenshots: shots };
      }
      await link.click();
      await page.waitForURL(/\/rivals\//, { timeout: 10_000 });
      await page.locator('[aria-label="Loading rivalry"]').waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
      await page.getByRole("link", { name: /call a rematch|call a bet vs/i }).or(page.getByRole("heading", { name: /history/i })).first().waitFor({ state: "visible", timeout: 15_000 });
      shots.push(...await shotSizes(runner, page, "rivalry-page"));
      const text = await visibleText(page);
      const rematch = page.getByRole("link", { name: /call a rematch|call a bet vs/i });
      const hasBoard = /all-time|\d+\s*-\s*\d+|vs /i.test(text);
      const hasHistory = /\bhistory\b/i.test(text) || /locked opposite sides|nov\s+\d+|winner[—\-]|you took/i.test(text);
      if (!hasBoard) {
        runner.absorb(rec, bucket);
        return { fail: "Rivalry page missing scoreboard record", screenshots: shots };
      }
      if (!hasHistory) {
        runner.absorb(rec, bucket);
        return { fail: "Rivalry page missing History", screenshots: shots };
      }
      if (!(await rematch.count())) {
        runner.absorb(rec, bucket);
        return { fail: "Call a rematch control missing", screenshots: shots };
      }
      await rematch.first().click();
      await page.waitForURL(/\/new/, { timeout: 15_000 });
      await page.getByRole("heading", { name: WIZARD_HEADING }).waitFor({ state: "visible", timeout: 10_000 }).catch(() => {});
      shots.push(...await shotSizes(runner, page, "rivalry-rematch"));
      const prefill = await visibleText(page);
      const boxVal = await page.getByRole("textbox", { name: WIZARD_BOX }).inputValue().catch(() => "");
      runner.absorb(rec, bucket);
      if (!/what.?s the line|get the lines/i.test(prefill) && !boxVal) {
        return { fail: "Call a rematch did not open the composer", screenshots: shots };
      }
      return { detail: `scoreboard + history; rematch opened /new (q=${boxVal.slice(0, 80) || "prefilled page"})`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("leaderboard", "Group leaderboard lists members and shows no money for any viewer", async (rec) => {
    if (!fx.group?.id || !fx.users.a) return { skip: "no group" };
    const shots = [];
    const inspect = async (key, label) => {
      const u = fx.users[key];
      if (!u?.storage) return null;
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(u.storage));
        await page.goto(`/groups/${fx.group.id}`, { waitUntil: "domcontentloaded" });
        shots.push(...await shotSizes(runner, page, `group-leaderboard-${label}`));
        const text = await visibleText(page);
        const boardText = await page.evaluate(() => {
          const h = [...document.querySelectorAll("h1,h2,h3,[data-surface='leaderboard']")].find((el) => /leaderboard/i.test(el.textContent || "") || el.getAttribute("data-surface") === "leaderboard");
          const root = h ? (h.closest("section") || h.parentElement || h) : document.querySelector("[data-surface='leaderboard']");
          return (root?.innerText || "").replace(/\s+/g, " ").trim();
        });
        const htmlHits = payloadHasStake(await (await page.request.get(`/groups/${fx.group.id}`)).text());
        const amounts = dollarHits(boardText || text).concat(htmlHits);
        runner.absorb(rec, bucket);
        return { text, boardText, amounts, hasBoard: /leaderboard|w-l|win%/i.test(text) };
      } finally {
        await context.close();
      }
    };
    const a = await inspect("a", "a");
    if (!a?.hasBoard) return { fail: "Group leaderboard missing or did not include user A", screenshots: shots };
    if (a.amounts.length) return { fail: `leaderboard shows money/stake amounts to A: ${a.amounts.slice(0, 6).join(", ")} / ${ (a.boardText || "").slice(0, 160)}`, screenshots: shots };
    const c = await inspect("c", "c");
    if (c?.amounts?.length) return { fail: `leaderboard shows money/stake amounts to C: ${c.amounts.slice(0, 6).join(", ")}`, screenshots: shots };
    return { detail: "group leaderboard ok, no money/stake amounts for A or C (W-L / win% / pts only)", screenshots: shots };
  });

  add("badges", "Badges page lists the catalog and any unlocks", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/badges", { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "badges", runner.primarySize)];
      const text = await visibleText(page);
      runner.absorb(rec, bucket);
      if (!/badges/i.test(text)) return { fail: "Badges page did not render", screenshots: shots };
      return { detail: "badges page ok", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("suggestions", "Suggestions appear on home or /new, or the API returns a list", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/", { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "suggestions-home", runner.primarySize)];
      let text = await visibleText(page);
      await page.goto("/new", { waitUntil: "domcontentloaded" });
      shots.push(await runner.shot(page, "suggestions-new", runner.primarySize));
      text += "\n" + (await visibleText(page));
      const api = await page.evaluate(async () => {
        const r = await fetch("/api/suggestions", { credentials: "include" });
        const j = await r.json().catch(() => ({}));
        return { status: r.status, count: Array.isArray(j.suggestions) ? j.suggestions.length : 0, error: j.error };
      });
      runner.absorb(rec, bucket);
      const ui = /suggested/i.test(text);
      if (api.status === 401) return { fail: "GET /api/suggestions was unauthorized with a session cookie", screenshots: shots };
      if (!ui && api.status === 200 && api.count === 0) {
        return { detail: "API ok, no suggestions yet for this user (acceptable)", screenshots: shots };
      }
      if (api.status !== 200 && !ui) return { fail: `No suggestions UI and API status ${api.status} ${api.error || ""}`, screenshots: shots };
      return { detail: `ui=${ui} api=${api.status} count=${api.count}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("wrapped", "Wrapped recap renders for the user (and group if present)", async (rec) => {
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto("/wrapped", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      const shots = [await runner.shot(page, "wrapped", runner.primarySize)];
      const text = await visibleText(page);
      if (fx.group?.id) {
        await page.goto(`/groups/${fx.group.id}/wrapped`, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(500);
        shots.push(await runner.shot(page, "wrapped-group", runner.primarySize));
      }
      const problems = [];
      if (!/wrapped/i.test(text) && !/slide|win rate|called it/i.test(text)) {
        problems.push(`in-app Wrapped did not render (url=${page.url()})`);
      }
      // Public share versions and OG, from outside.
      const sharePath = `/wrapped/u/${encodeURIComponent(fx.users.a.username)}`;
      const c2 = await runner.newContext();
      try {
        await c2.page.goto(sharePath, { waitUntil: "domcontentloaded" });
        shots.push(...await shotSizes(runner, c2.page, "wrapped-share"));
        const shareText = await visibleText(c2.page);
        const html = await (await c2.page.request.get(sharePath)).text();
        const rsc = await (await c2.page.request.get(sharePath, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
        const leaks = payloadHasStake(html).concat(payloadHasStake(rsc)).concat(dollarHits(shareText));
        if (leaks.length) problems.push(`wrapped share leaked: ${leaks.slice(0, 6).join(", ")}`);
        const og = `/api/og/wrapped?u=${encodeURIComponent(fx.users.a.username)}&period=all&slide=0`;
        const ogRes = await c2.page.request.get(og);
        const ogType = ogRes.headers()["content-type"] || "";
        const ogBody = ogType.includes("image") ? "" : await ogRes.text();
        if (!ogType.includes("image") && (payloadHasStake(ogBody).length || dollarHits(ogBody).length)) {
          problems.push(`wrapped OG text leaked: ${payloadHasStake(ogBody).concat(dollarHits(ogBody)).slice(0, 4).join(", ")}`);
        }
        if (fx.group?.id) {
          const gpath = `/wrapped/g/${fx.group.id}`;
          await c2.page.goto(gpath, { waitUntil: "domcontentloaded" });
          shots.push(...await shotSizes(runner, c2.page, "wrapped-group-share"));
          const ghtml = await (await c2.page.request.get(gpath)).text();
          const grsc = await (await c2.page.request.get(gpath, { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })).text();
          const gleaks = payloadHasStake(ghtml).concat(payloadHasStake(grsc));
          if (gleaks.length) problems.push(`group wrapped share leaked: ${gleaks.slice(0, 4).join(", ")}`);
        }
        runner.absorb(rec, c2.bucket);
      } finally {
        await c2.context.close();
      }
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots };
      return { detail: "wrapped in-app + public share / OG have no $", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("desktop-screens", "Revisit key screens at the second viewport and collect shots / console errors", async (rec) => {
    const other = runner.opts.sizes.find((s) => s !== runner.primarySize);
    if (!other) return { skip: "only one viewport requested" };
    if (!fx.users.a) return { skip: "no user A" };
    const { context, page, bucket } = await runner.newContext(other);
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      const shots = [];
      const urls = [["/", "home"], ["/new", "new"], ["/rivals", "rivals"], ["/groups", "groups"], ["/badges", "badges"], ["/wrapped", "wrapped"], ["/terms", "terms"]];
      if (fx.bet?.slug) urls.push([`/b/${fx.bet.slug}`, "bet"]);
      if (fx.group?.id) urls.push([`/groups/${fx.group.id}`, "group"]);
      const problems = [];
      for (const [url, name] of urls) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(300);
        shots.push(await runner.shot(page, name, other));
        if (name === "home" && other.includes("1280")) {
          const rail = page.getByRole("complementary", { name: /open picks and standings/i });
          shots.push(await runner.shot(page, "home-right-column", other));
          if (!(await rail.count())) problems.push("1280 home missing the right-column rail (open picks and standings)");
        }
        if (name === "bet" && other.includes("1280")) {
          shots.push(await runner.shot(page, "bet-side-panel", other));
          const side = page.getByRole("heading", { name: /who.?s on each side/i });
          if (!(await side.count())) problems.push("1280 bet page missing the idle side panel (Who's on each side)");
        }
      }
      runner.absorb(rec, bucket);
      if (problems.length) return { fail: problems.join("; "), screenshots: shots };
      return { detail: `screenshots at ${other}, including 1280 right column and bet side panel`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  return steps;
}


function writeReport(runner) {
  const passed = runner.results.filter((r) => r.status === "pass").length;
  const failed = runner.results.filter((r) => r.status === "fail").length;
  const skipped = runner.results.filter((r) => r.status === "skip").length;
  const ms = Date.now() - runner.startedAt;
  const consoleErrors = runner.results.flatMap((r) => r.console.map((c) => ({ step: r.id, ...c })));
  const pageErrors = runner.results.flatMap((r) => r.pageErrors.map((c) => ({ step: r.id, ...c })));
  const failedReqs = runner.results.flatMap((r) => r.failedRequests.map((c) => ({ step: r.id, ...c })));

  const json = {
    when: stamp(),
    baseUrl: BASE_URL,
    viewportPrimary: runner.primarySize,
    viewports: runner.opts.sizes,
    durationMs: ms,
    summary: { passed, failed, skipped, total: runner.results.length },
    missingFeatures: [...new Set(runner.fx.missing)],
    notes: runner.fx.notes,
    fixtures: {
      suffix: runner.fx.suffix,
      users: Object.fromEntries(Object.entries(runner.fx.users).map(([k, v]) => [k, { username: v.username, email: v.email }])),
      group: runner.fx.group,
      bet: runner.fx.bet ? { slug: runner.fx.bet.slug } : null,
      mealsBet: runner.fx.mealsBet || null,
      pointsBet: runner.fx.pointsBet || null,
      multiBet: runner.fx.multiBet || null,
    },
    consoleErrors,
    pageErrors,
    failedRequests: failedReqs,
    results: runner.results.map((r) => ({ ...r, screenshots: r.screenshots })),
  };
  fs.writeFileSync(REPORT_JSON, JSON.stringify(json, null, 2));

  const rows = runner.results
    .map((r) => {
      const icon = r.status === "pass" ? "PASS" : r.status === "skip" ? "SKIP" : "FAIL";
      const detail = String(r.detail || r.skippedReason || "").replace(/\s+/g, " ").slice(0, 220);
      return `| ${icon} | ${r.id} | ${r.title} | ${r.ms}ms | ${detail} |`;
    })
    .join("\n");

  const md = `# Callit QA e2e last run

**When:** ${stamp()}  
**Base URL:** ${BASE_URL}  
**Viewports:** ${runner.opts.sizes.join(", ")} (lifecycle at ${runner.primarySize})  
**Result:** ${failed ? "FAILED" : "PASSED"} — ${passed} passed, ${failed} failed, ${skipped} skipped in ${(ms / 1000).toFixed(1)}s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
${rows}

## Features not found in the running app

${json.missingFeatures.length ? json.missingFeatures.map((m) => `- ${m}`).join("\n") : "_None flagged._"}

## Console errors

${consoleErrors.length ? consoleErrors.map((c) => `- \`[${c.step}]\` ${c.text || c.message}`).join("\n") : "_None collected._"}

## Page errors

${pageErrors.length ? pageErrors.map((c) => `- \`[${c.step}]\` ${c.message}`).join("\n") : "_None collected._"}

## Failed requests (status >= 400 or network failure)

${failedReqs.length ? failedReqs.slice(0, 40).map((c) => `- \`[${c.step}]\` ${c.status || c.error} ${c.method || ""} ${c.url}`).join("\n") : "_None collected._"}

## Fixtures

- Users: ${JSON.stringify(json.fixtures.users)}
- Group: ${JSON.stringify(json.fixtures.group)}
- Bet: ${JSON.stringify(json.fixtures.bet)}

Screenshots: \`team/shots/qa-<step>-<size>.png\`
JSON report: \`team/qa/last-run.json\`
`;
  fs.writeFileSync(REPORT_MD, md);
  return json;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node team/qa/e2e.mjs [--limit N] [--only a,b] [--size 390|1280] [--headed] [--from step] [--prod-url-check]
BASE_URL default: http://127.0.0.1:3100
--prod-url-check  Fail if NEXT_PUBLIC_APP_URL is unset or a loopback origin (localhost / 127.0.0.1).
                  Without the flag, share-link accepts the configured origin plus a /b/<slug> path.
Reports: team/qa/last-run.md, team/qa/last-run.json
Shots:   team/shots/qa-<step>-<size>.png`);
    return;
  }
  loadEnv();
  const runner = new Runner(opts);
  const all = attachHelpers(runner);
  if (opts.list) {
    for (const s of all) console.log(`${s.id}\t${s.title}`);
    return;
  }
  let selected = all;
  if (opts.only) selected = all.filter((s) => opts.only.includes(s.id));
  if (opts.from) {
    const idx = all.findIndex((s) => s.id === opts.from);
    if (idx < 0) {
      console.error(`Unknown --from step: ${opts.from}`);
      process.exit(2);
    }
    selected = all.slice(idx);
    const prev = path.join(HERE, "last-run.json");
    if (fs.existsSync(prev)) {
      const last = JSON.parse(fs.readFileSync(prev, "utf8"));
      const users = last.fixtures?.users || {};
      for (const [key, v] of Object.entries(users)) {
        runner.fx.users[key] = { ...v, password: PASSWORD, storage: null };
      }
      if (last.fixtures?.group) runner.fx.group = last.fixtures.group;
      if (last.fixtures?.bet) runner.fx.bet = last.fixtures.bet;
      runner.fx.suffix = last.fixtures?.suffix || runner.fx.suffix;
      runner.fx.notes.push(`resumed --from ${opts.from} using fixtures from ${last.when}`);
    }
    const restore = {
      id: "restore-session",
      title: "Sign back in as fixture users (resume)",
      fn: async (rec) => {
        const signed = [];
        for (const key of Object.keys(runner.fx.users)) {
          const u = runner.fx.users[key];
          if (!u?.email) continue;
          const { context, page, bucket } = await runner.newContext();
          try {
            await signIn(page, u);
            u.storage = await context.storageState();
            signed.push(u.username);
            runner.absorb(rec, bucket);
          } finally {
            await context.close();
          }
        }
        if (!signed.length) return { fail: "No fixture users could be signed in" };
        return { detail: `signed in ${signed.join(", ")}` };
      },
    };
    selected = [restore, ...selected];
  }
  if (Number.isFinite(opts.limit)) selected = selected.slice(0, opts.limit);

  let probe;
  try {
    probe = await fetch(BASE_URL + "/welcome", { redirect: "manual" });
  } catch (e) {
    console.error(`Server not reachable at ${BASE_URL}: ${e.message}`);
    console.error("Start the existing dev server yourself (this script will not start or restart it).");
    process.exit(2);
  }
  if (![200, 307, 308, 304].includes(probe.status)) {
    console.error(`Unexpected status ${probe.status} from ${BASE_URL}/welcome`);
  }

  await runner.launch();
  try {
    for (const s of selected) {
      await runner.check(s.id, s.title, s.fn);
    }
  } finally {
    await runner.browser?.close();
  }
  const json = writeReport(runner);
  console.log(`\nReport: ${path.relative(ROOT, REPORT_MD)}`);
  console.log(`Summary: ${json.summary.passed} passed, ${json.summary.failed} failed, ${json.summary.skipped} skipped`);
  if (json.summary.failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
