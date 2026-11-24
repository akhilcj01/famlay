/**
 * Pure view helpers for the Venmo-style ledger rows (feed, home, group page) and the inbox
 * (DIRECTION §3.4, §4.13). No React, no DB. Stored activity and notification text is never
 * rewritten; these only shape what a row prints.
 */
import { activityText } from "./market-view";

/** Pictographic emoji, symbols and their joiners/variation selectors (U+1F000-1FAFF, U+2600-27BF, …). */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{1F1E6}-\u{1F1FF}\u{FE0E}\u{FE0F}\u{200D}\u{20E3}]/gu;

/** Drop every emoji from a display string (older rows carry a trophy before group names and a glyph before badge names). */
export function stripEmoji(s: string): string {
  return s.replace(EMOJI, "").replace(/\s{2,}/g, " ").trim();
}

/** "$10", "$4.56", "100 pts", "2 meals", "41¢", "1 favor" (with an optional leading sign). */
const AMOUNT = /[+\-\u2212]?(?:\$\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:pts|meals?|favors?|¢)(?![a-z]))/gi;

/**
 * Remove stake amounts from a row for viewers outside the bet (§4.6, §3.4: "Amounts show only to
 * participants"; group members who aren't on the bet see no amounts either). "opened “X” · $10 a pick" -> "opened “X”"; "paid TJ $4.56 · settled up"
 * -> "paid TJ · settled up". Odds (+148, −362) and lines (O/U 15.5) are prices, not amounts, and stay.
 */
export function hideAmounts(s: string): string {
  return s
    .replace(new RegExp(`\\s*·\\s*(?:${AMOUNT.source})\\s+(?:a pick|per pick|changed hands)`, "gi"), "")
    .replace(AMOUNT, "")
    .replace(/\s+·\s*$/g, "")
    .replace(/\s+([·:,])/g, (_, p: string) => (p === "·" ? " ·" : p))
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The verb half of a ledger row: "locked TJ −362 · Winner", "opened a bet", "joined QA Crew".
 * Emoji are dropped, minus signs are real, and the bet title (which the row prints on its own line
 * as a link) is taken out of the sentence.
 */
export function ledgerText(text: string, opts: { betTitle?: string | null; amounts: boolean; type?: string }): string {
  let s = stripEmoji(activityText(text));
  if (opts.type === "JOINED" && s === "joined") return "joined Famlay";
  const t = opts.betTitle?.trim();
  if (t) {
    const q = `“${t}”`;
    s = s.replace(` on ${q}`, "").replace(q, "a bet");
  }
  if (!opts.amounts) s = hideAmounts(s);
  return s.replace(/\s{2,}/g, " ").trim();
}

/** Odds tokens inside a row, so they can be set in tabular mono: "+148", "−362", "EVEN". */
export const ODDS_TOKEN = /([+\u2212]\d{3,5}\b|\bEVEN\b)/;

export type LedgerItem = { id: string; type: string; text: string; createdAt: Date; user: { id: string; username: string } };
export type LedgerRow<T extends LedgerItem> = { kind: "one"; item: T } | { kind: "joined"; id: string; items: T[]; verb: string; createdAt: Date };

const JOIN_TYPES = new Set(["JOINED", "GROUP_JOINED"]);

/**
 * Collapse runs of consecutive "joined" rows (same type and same text, e.g. "joined" or
 * "joined QA Crew") into one row, so the feed isn't twenty identical lines. Runs of one stay as is.
 */
export function collapseJoins<T extends LedgerItem>(items: T[]): LedgerRow<T>[] {
  const out: LedgerRow<T>[] = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    const key = `${it.type}|${stripEmoji(it.text)}`;
    if (JOIN_TYPES.has(it.type) && prev) {
      const first = prev.kind === "one" ? prev.item : prev.items[0];
      if (`${first.type}|${stripEmoji(first.text)}` === key) {
        if (prev.kind === "one") out[out.length - 1] = { kind: "joined", id: `j:${first.id}`, items: [first, it], verb: ledgerText(first.text, { amounts: false, type: first.type }), createdAt: first.createdAt };
        else prev.items.push(it);
        continue;
      }
    }
    out.push({ kind: "one", item: it });
  }
  return out;
}

/** "QA E, QA D +3": the first two distinct names, then the rest as a count. */
export function joinedNames(names: string[], show = 2): string {
  const uniq = [...new Set(names)];
  const head = uniq.slice(0, show).join(", ");
  return uniq.length > show ? `${head} +${uniq.length - show}` : head;
}

/** Distinct people in a collapsed run. */
export function joinedCount(items: { user: { id: string } }[]): number {
  return new Set(items.map((i) => i.user.id)).size;
}

// ---------- Inbox ----------

export type InboxNotice = { type: string; dedupeKey?: string | null; title: string; body: string; actor?: string; question?: string };

/**
 * Inbox row copy (§4.13): a clear primary line (who + what) and a secondary line (the bet, or the
 * stored body), built from the notification's actor and full question rather than the push title,
 * which is clipped to 30 characters for lock screens.
 */
export function inboxLines(n: InboxNotice): { who: string | null; primary: string; secondary: string } {
  const who = n.actor ? stripEmoji(n.actor) : null;
  const question = n.question ? stripEmoji(n.question) : null;
  switch (n.type) {
    case "other_side_taken":
      return { who, primary: who ? `${who} took the other side` : stripEmoji(n.title), secondary: question ?? stripEmoji(n.body) };
    case "invited_to_bet":
      return { who, primary: who ? `${who} invited you to a bet` : stripEmoji(n.title), secondary: question ?? stripEmoji(n.body) };
    case "friend_joined":
      return { who, primary: who ? `${who} joined Famlay` : stripEmoji(n.title), secondary: "You're on the same ledger now." };
    case "result_proposed":
      return { who, primary: who ? `${who} called the result` : stripEmoji(n.title), secondary: question ? `${question}. Confirm it or dispute it.` : stripEmoji(n.body) };
    case "bet_settled":
      return { who: null, primary: "A bet you're on is settled", secondary: question ?? stripEmoji(n.body) };
    default:
      return { who, primary: stripEmoji(n.title), secondary: stripEmoji(n.body) };
  }
}

/**
 * The ids a notification's dedupe key carries (lib/notify.ts): invited_to_bet:{to}:{bet},
 * friend_joined:{to}:{friend}, other_side_taken:{to}:{market}:{actor}. The inbox uses them to print
 * full names and the full bet question for rows written before `actor`/`question` were stored.
 */
export function noticeRefs(type: string, dedupeKey: string | null | undefined): { betId?: string; marketId?: string; actorId?: string } {
  const p = (dedupeKey ?? "").split(":");
  if (p[0] !== type) return {};
  if (type === "invited_to_bet" && p.length === 3) return { betId: p[2] };
  if (type === "friend_joined" && p.length === 3) return { actorId: p[2] };
  if (type === "other_side_taken" && p.length === 4) return { marketId: p[2], actorId: p[3] };
  return {};
}

/**
 * Stable id for the inbox monogram color: the actor's user id where the dedupe key carries it
 * (friend_joined:{to}:{friend}, other_side_taken:{to}:{market}:{actor}), else their name.
 */
export function inboxActorKey(n: { type: string; dedupeKey?: string | null; actor?: string }): string {
  const parts = (n.dedupeKey ?? "").split(":");
  if ((n.type === "friend_joined" || n.type === "other_side_taken") && parts.length >= 3) return parts[parts.length - 1];
  return n.actor ?? n.type;
}

/** Unread count for the bell: "1".."9", then "9+". */
export function unreadBadge(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 9 ? "9+" : String(Math.floor(n));
}
