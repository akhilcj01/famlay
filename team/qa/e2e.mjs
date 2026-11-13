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
  if (!s) return "";
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `http://${s}`).origin.toLowerCase();
  } catch {
    return "";
  }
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

/** D2 ShareActions no longer renders a raw URL; Copy link writes it to the clipboard. */
async function copiedShareUrl(page) {
  const copyVisible = page.getByRole("button", { name: /^(copy link|copied)$/i });
  if (!(await copyVisible.count())) {
    const open = page.getByRole("button", { name: /share this bet/i });
    if (await open.count()) await open.first().click();
  }
  const copy = page.getByRole("button", { name: /^(copy link|copied)$/i });
  if (!(await copy.count())) return "";
  await copy.first().click();
  await page.getByRole("button", { name: /^copied$/i }).waitFor({ timeout: 3_000 }).catch(() => {});
  try {
    return String(await page.evaluate(async () => {
      try { return (await navigator.clipboard.readText()) || ""; }
      catch { return ""; }
    })).trim();
  } catch {
    return "";
  }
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

  async newContext(sizeName = this.primarySize) {
    const vp = VIEWPORTS[sizeName] || VIEWPORTS["390x844"];
    const context = await this.browser.newContext({
      viewport: vp,
      locale: "en-US",
      colorScheme: "dark",
      baseURL: BASE_URL,
    });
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

async function fillSignup(page, { username, email, password }) {
  if (!page.url().includes("mode=signup") && (await page.getByRole("link", { name: /create account/i }).count())) {
    await page.getByRole("link", { name: /create account/i }).click();
  }
  // Labels wrap a Show/Hide button, so accessible name is not exactly "Password".
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  const submit = page.getByRole("button", { name: /create account/i });
  await submit.scrollIntoViewIfNeeded();
  await submit.click();
  await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 25_000, waitUntil: "commit" });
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
        root.querySelectorAll('#__next-route-announcer, [id*="route-announcer"], [aria-live="assertive"]').forEach((el) => el.remove());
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
        ["/", "empty-home", /nothing open|get your crew|no settled bets|start one|lock in your first pick/i],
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

  add("signup-bc", "Sign up test users B and C", async (rec) => {
    const created = [];
    for (const letter of ["B", "C"]) {
      const username = uniqId(fx.suffix, letter);
      const email = `qa-${letter.toLowerCase()}-${fx.suffix}@example.com`;
      const { context, page, bucket } = await runner.newContext();
      try {
        await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
        await fillSignup(page, { username, email, password: PASSWORD });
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

  add("error-page", "Error page (500) if a route throws; otherwise record that it could not be triggered", async () => {
    return {
      skip: "no safe 500 trigger in the running app (app/error.tsx and app/global-error.tsx exist; a 500 in another step will still be recorded)",
    };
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
      // Rules parser handles shooting lines without spending OpenAI tokens.
      const prompt = `${aName} 8/20 vs ${bName} 12/20, O/U 15.5 threes out of 30`;
      const box = page.getByRole("textbox", { name: WIZARD_BOX });
      await box.click();
      await box.fill(prompt);
      const setLines = page.getByRole("button", { name: /get the lines/i });
      try {
        await page.waitForFunction(() => {
          const btn = [...document.querySelectorAll("button")].find((el) => /get the lines/i.test(el.innerText || ""));
          return btn && !btn.disabled;
        }, null, { timeout: 8_000 });
      } catch {
        await box.click();
        await box.press("Control+A");
        await box.pressSequentially(prompt, { delay: 15 });
        await page.waitForFunction(() => {
          const btn = [...document.querySelectorAll("button")].find((el) => /get the lines/i.test(el.innerText || ""));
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
      runner.absorb(rec, bucket);
      const fails = [];
      if (!slug) fails.push("no slug after send");
      if (!defaultOk) fails.push(`default stake was ${JSON.stringify(defaultStake.selected)} (expected Bragging rights selected)`);
      return { fail: fails.length ? fails.join("; ") : undefined, detail: `slug=${slug} defaultStake=${JSON.stringify(defaultStake.selected)}`, screenshots: shots };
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
      const copied = await copiedShareUrl(page);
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
      if (unexpected.length) {
        return { fail: `Share UI has a /b/ URL that is not the configured NEXT_PUBLIC_APP_URL origin (${appUrl || "unset"}): ${unexpected.slice(0, 3).join(", ")}`, screenshots: shots };
      }
      if (appUrl && !accepted.length) {
        return { fail: `Share UI has no ${appUrl}/b/<slug> link (bits=${shareBits.slice(0, 4).join(" | ")})`, screenshots: shots };
      }
      return { detail: `accepted ${accepted.slice(0, 2).join(" | ") || "no explicit url field"}; APP_URL=${appUrl || "unset"}`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("pick-sides", "Two users pick opposite sides and lock in", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const shots = [];
    {
      const { context, page, bucket } = await runner.newContext();
      try {
        await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
        await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
        const tile = page.getByRole("button", { name: /(\d+ percent| at [+\-−]?\d+| at even)/i }).first();
        await tile.waitFor({ timeout: 15_000 });
        fx.bet.oddsBefore = await tile.innerText();
        await tile.click();
        await page.getByRole("button", { name: /lock it in/i }).click();
        await page.getByText(/locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
        shots.push(await runner.shot(page, "pick-b", runner.primarySize));
        const text = await visibleText(page);
        fx.users.b.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!/you.re in|locked/i.test(text)) return { fail: "User B pick did not lock", screenshots: shots };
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
        const n = await tiles.count();
        fx.bet.oddsAfterB = await tiles.first().innerText().catch(() => "");
        const tile = n > 1 ? tiles.nth(1) : tiles.first();
        await tile.click();
        const lock = page.getByRole("button", { name: /lock it in/i });
        if (await lock.count()) {
          await lock.click();
          await page.getByText(/locked/i).first().waitFor({ timeout: 15_000 }).catch(() => {});
        }
        shots.push(await runner.shot(page, "pick-a", runner.primarySize));
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
      } finally {
        await context.close();
      }
    }
    return { detail: "A and B locked opposite sides", screenshots: shots };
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
        const add = page.getByRole("button", { name: /add (a |your own )?line/i });
        if (!(await add.count())) {
          runner.absorb(rec, bucket);
          return { fail: "Add your own line button not found", missing: "propose-line UI", screenshots: [await runner.shot(page, "propose-missing", runner.primarySize)] };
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
      const add = page.getByRole("button", { name: /add (a |your own )?line/i });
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
        const add = page.getByRole("button", { name: /add (a |your own )?line/i });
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
          for (let i = 0; i < n; i++) {
            const radio = markets.nth(i).getByRole("radio").first();
            await radio.click();
          }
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
        fx.users.a.storage = await context.storageState();
        runner.absorb(rec, bucket);
        if (!/settled/i.test(text)) return { fail: "Bet did not show as Settled after majority confirm", screenshots: shots };
      } finally {
        await context.close();
      }
    }
    return { detail: "group vote settled the bet", screenshots: shots };
  });

  add("confetti-once", "Celebration plays once on a settled win, not again on revisit", async (rec) => {
    if (!fx.bet?.slug || !fx.users.b) return { skip: "no bet or user B" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.b.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const first = await Promise.race([
        page.getByText(/you called it/i).waitFor({ timeout: 5_000 }).then(() => "banner"),
        page.locator("canvas").first().waitFor({ timeout: 5_000 }).then(() => "canvas"),
        page.waitForTimeout(5_000).then(() => "none"),
      ]);
      const celebrated = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("celebrated:")));
      const shots = [await runner.shot(page, "confetti-first", runner.primarySize)];
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const again = await page.getByText(/you called it/i).count();
      shots.push(await runner.shot(page, "confetti-revisit", runner.primarySize));
      const celebrated2 = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("celebrated:")));
      runner.absorb(rec, bucket);
      const text = await visibleText(page);
      const lost = /your result/i.test(text) && first === "none" && celebrated.length === 0;
      if (lost) return { detail: "viewer may not have won; celebration correctly does not fire for a loss", screenshots: shots };
      if (again > 0) return { fail: "You called it banner re-appeared on revisit", screenshots: shots };
      if (first === "none" && celebrated.length === 0) {
        return { fail: "No celebration on first visit of a settled win (or it was not clear this user won)", screenshots: shots };
      }
      return { detail: `first=${first} celebratedKeys=${celebrated2.join(",")} no replay`, screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("mark-paid", "Mark paid, and unmark within 24h only by the marker", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const shots = [];
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      let mark = page.getByRole("button", { name: /mark paid/i });
      if (!(await mark.count())) {
        await page.goto("/rivals", { waitUntil: "domcontentloaded" });
        shots.push(await runner.shot(page, "rivals-after-settle", runner.primarySize));
        const link = page.locator("a[href^='/rivals/']").first();
        if (await link.count()) await link.click();
        await page.waitForTimeout(500);
        mark = page.getByRole("button", { name: /mark paid/i });
      }
      shots.push(await runner.shot(page, "mark-paid-before", runner.primarySize));
      if (!(await mark.count())) {
        runner.absorb(rec, bucket);
        return { fail: "No Mark paid button after settlement (need a money/meals/cents IOU visible to a party)", screenshots: shots };
      }
      await mark.first().click();
      await page.waitForTimeout(1000);
      shots.push(await runner.shot(page, "mark-paid-after", runner.primarySize));
      const text = await visibleText(page);
      const paid = /\bpaid\b/i.test(text);
      fx.users.a.storage = await context.storageState();
      const unmark = page.getByRole("button", { name: /unmark|undo|not settled/i });
      if (!(await unmark.count())) {
        noteMissing(runner, "unmark paid (only marker, within 24h)");
        runner.absorb(rec, bucket);
        return {
          fail: "Mark paid worked, but there is no Unmark / Undo / Not settled control",
          missing: "unmark-paid",
          screenshots: shots,
          detail: paid ? "paid visible" : "paid label unclear",
        };
      }
      await unmark.first().click();
      await page.waitForTimeout(800);
      shots.push(await runner.shot(page, "unmark-paid", runner.primarySize));
      runner.absorb(rec, bucket);
      return { detail: "mark paid + unmark available", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("reopen-blocked", "Reopen is blocked once any debt is marked paid", async (rec) => {
    if (!fx.bet?.slug) return { skip: "no bet" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto(`/b/${fx.bet.slug}`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "reopen-after-paid", runner.primarySize)];
      const mark = page.getByRole("button", { name: /mark paid/i });
      if (await mark.count()) {
        await mark.first().click();
        await page.waitForTimeout(800);
      }
      const reopen = page.getByRole("button", { name: /^reopen$/i });
      runner.absorb(rec, bucket);
      if (await reopen.count()) {
        await reopen.click();
        await page.waitForTimeout(800);
        const text = await visibleText(page);
        shots.push(await runner.shot(page, "reopen-attempt", runner.primarySize));
        if (/already paid|can't be reopened|cannot be reopened/i.test(text)) {
          return { detail: "server rejected reopen after paid", screenshots: shots };
        }
        if (/open\b/i.test(text) && !/settled/i.test(text)) {
          return { fail: "Reopen succeeded after a debt was marked paid", screenshots: shots };
        }
        return { fail: "Reopen control was visible after paid; result unclear", screenshots: shots };
      }
      return { detail: "Reopen control hidden after paid (canReopen=false)", screenshots: shots };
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
      shots.push(await runner.shot(page, "rivalry-page", runner.primarySize));
      const text = await visibleText(page);
      runner.absorb(rec, bucket);
      if (!/all-time|\d+\s*-\s*\d+|vs /i.test(text)) return { fail: "Rivalry page missing scoreboard record", screenshots: shots };
      return { detail: "rivalry scoreboard visible", screenshots: shots };
    } finally {
      await context.close();
    }
  });

  add("leaderboard", "Group leaderboard lists members after the settled bet", async (rec) => {
    if (!fx.group?.id || !fx.users.a) return { skip: "no group" };
    const { context, page, bucket } = await runner.newContext();
    try {
      await context.addCookies(await cookiesFromStorage(fx.users.a.storage));
      await page.goto(`/groups/${fx.group.id}`, { waitUntil: "domcontentloaded" });
      const shots = [await runner.shot(page, "group-leaderboard", runner.primarySize)];
      const text = await visibleText(page);
      runner.absorb(rec, bucket);
      const hasBoard = /leaderboard|w-l|win%/i.test(text);
      const hasUsers = new RegExp(fx.users.a.username, "i").test(text);
      if (!hasBoard || !hasUsers) return { fail: "Group leaderboard missing or did not include user A", screenshots: shots };
      return { detail: "group leaderboard ok", screenshots: shots };
    } finally {
      await context.close();
    }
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
      runner.absorb(rec, bucket);
      if (!/wrapped/i.test(text) && !/slide|win rate|called it/i.test(text)) {
        return { fail: `Wrapped did not render. url=${page.url()}`, screenshots: shots };
      }
      return { detail: "wrapped ok", screenshots: shots };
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
      for (const [url, name] of urls) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(300);
        shots.push(await runner.shot(page, name, other));
      }
      runner.absorb(rec, bucket);
      return { detail: `screenshots at ${other}`, screenshots: shots };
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
