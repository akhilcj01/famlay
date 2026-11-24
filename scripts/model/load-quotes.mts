/**
 * Kalshi's own pre-game prices for settled NBA player lines, for the backtest: every rung's last
 * bid and ask in the hours before tip-off, and how it settled. Public market data, no key. Resumable
 * (events already written are skipped) and gentle (about four requests a second).
 *   npx tsx scripts/model/load-quotes.mts [every=1] [series...]
 * `every` samples one event in N from before Kalshi's historical cutoff, where prices come one
 * market at a time; newer events are read a hundred markets a request.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const API = "https://api.elections.kalshi.com/trade-api/v2";
const DIR = new URL("./.data/", import.meta.url).pathname;
const every = Number(process.argv[2] ?? 1) || 1;
const SERIES = process.argv.slice(3).length ? process.argv.slice(3) : ["KXNBAPTS", "KXNBAREB", "KXNBAAST", "KXNBA3PT"];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type J = Record<string, any>;

let last = 0;
async function get(path: string): Promise<J | null> {
  for (let tries = 0; tries < 4; tries++) {
    const wait = last + 340 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const r = await fetch(API + path, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (r?.status === 429) {
      await sleep(5_000 * (tries + 1));
      continue;
    }
    if (!r?.ok) return null;
    return (await r.json()) as J;
  }
  return null;
}
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const dollars = (x: J | undefined, k: string) => {
  const v = x?.[`${k}_dollars`] ?? x?.[k];
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

const cutoff = ts((await get("/historical/cutoff"))?.market_settled_ts ?? "2026-09-22T00:00:00Z");

for (const series of SERIES) {
  const file = `${DIR}quotes-${series}.jsonl`;
  const done = new Set(existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).event) : []);
  const events: J[] = [];
  let cursor = "";
  do {
    const d = await get(`/events?series_ticker=${series}&status=settled&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!d) break;
    events.push(...(d.events ?? []));
    cursor = d.cursor ?? "";
  } while (cursor);
  console.log(series, events.length, "settled events,", done.size, "already read");
  let k = 0;
  for (const ev of events) {
    const t = ev.event_ticker as string;
    if (done.has(t)) continue;
    // Before the historical cutoff (told by the date in the ticker, with a day's margin), sample
    // without asking for anything first.
    const day = /-(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})/.exec(t);
    const when = day ? Date.UTC(2000 + Number(day[1]), "JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC".indexOf(day[2]) / 3, Number(day[3])) / 1000 : Infinity;
    let old = when < cutoff - 86400;
    if (old && k++ % every !== 0) continue;
    let d = old ? null : await get(`/markets?event_ticker=${t}&limit=200`);
    if (!d?.markets?.length) {
      old = true;
      d = await get(`/historical/markets?event_ticker=${t}&limit=200`);
    }
    const markets = (d?.markets ?? []).filter((m: J) => m.floor_strike != null && (m.result === "yes" || m.result === "no"));
    if (!markets.length) {
      appendFileSync(file, JSON.stringify({ event: t, rungs: [] }) + "\n");
      continue;
    }
    // Tip-off is about three hours before the market's expected expiration; read up to then.
    const exp = ts(markets[0].expected_expiration_time ?? markets[0].close_time);
    const end = exp - 2.5 * 3600;
    const start = end - 30 * 3600;
    const candles = new Map<string, J[]>();
    if (!old && exp > cutoff) {
      for (let i = 0; i < markets.length; i += 100) {
        const tk = markets.slice(i, i + 100).map((m: J) => m.ticker).join(",");
        const c = await get(`/markets/candlesticks?market_tickers=${tk}&start_ts=${start}&end_ts=${end}&period_interval=60`);
        for (const m of c?.markets ?? []) candles.set(m.market_ticker ?? m.ticker, m.candlesticks ?? []);
      }
    } else {
      for (const m of markets) {
        const c = await get(`/historical/markets/${m.ticker}/candlesticks?start_ts=${start}&end_ts=${end}&period_interval=60`);
        candles.set(m.ticker, c?.candlesticks ?? []);
      }
    }
    const rungs = markets.map((m: J) => ({
      name: String(m.title ?? "").split(":")[0].trim(),
      line: Number(m.floor_strike),
      yes: m.result === "yes",
      quotes: (candles.get(m.ticker) ?? []).map((c: J) => [c.end_period_ts, dollars(c.yes_bid, "close"), dollars(c.yes_ask, "close")]).filter((q: any[]) => q[1] != null && q[2] != null),
    }));
    appendFileSync(file, JSON.stringify({ event: t, exp, rungs }) + "\n");
  }
}
console.log("done");
