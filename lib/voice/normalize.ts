/**
 * Clean up a model's draft into a valid VoiceDraft (pure). The model is told the rules; this enforces
 * them: exactly two sides, a record no bigger than its games, each condition's sign matching the side
 * it favors, condition points capped so p stays in 3..97, known game ids, at most 12 lines / 3 follow-ups.
 */
import { detectGame } from "./fallback";
import { baseProbability, capAdjust } from "./odds";
import { GAME_TYPES, VOICE_FORMATS, VOICE_LINE_KINDS, zVoiceDraft, type VoiceCondition, type VoiceDraft, type VoiceFormat, type VoiceLine, type VoiceLineKind, type VoiceSide } from "./types";

type Loose = Record<string, unknown>;
const s = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Loose | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function normalizeDraft(raw: unknown, source: "ai" | "rules", hintText = ""): VoiceDraft | null {
  const r = obj(raw);
  if (!r) return null;
  const sidesIn = arr(r.sides).map(obj).filter(Boolean) as Loose[];
  if (sidesIn.length < 2) return null;
  const sides = sidesIn.slice(0, 2).map((x, i): VoiceSide => {
    const people = [...new Set(arr(x.people).map((p) => s(p, 40)).filter(Boolean))].slice(0, 6);
    const label = s(x.label, 60) || people.join(" + ").slice(0, 60) || (i === 0 ? "Side A" : "Side B");
    const club = s(x.club, 60);
    return { label, people, ...(club ? { club } : {}) };
  }) as [VoiceSide, VoiceSide];

  const format: VoiceFormat = (VOICE_FORMATS as readonly string[]).includes(String(r.format)) ? (r.format as VoiceFormat) : "1v1";
  const gameType = GAME_TYPES.some((g) => g.id === r.gameType) ? String(r.gameType) : (detectGame(hintText, sides.some((x) => x.club)) ?? "custom");

  const rec = obj(r.record);
  let record: VoiceDraft["record"];
  if (rec) {
    const games = Math.round(n(rec.games) ?? 0);
    const wins = Math.round(n(rec.wins) ?? -1);
    const idx = n(rec.sideIndex);
    if (games > 0 && wins >= 0 && wins <= games && (idx === 0 || idx === 1)) record = { sideIndex: idx, wins, games: Math.min(games, 10000), text: s(rec.text, 120) || `${wins} of ${games}` };
  }

  const base = baseProbability(record);
  let sum = 0;
  const conditions: VoiceCondition[] = [];
  for (const c of arr(r.conditions).map(obj)) {
    if (!c) continue;
    const text = s(c.text, 120);
    const pts = n(c.adjustPct);
    if (!text || pts == null) continue;
    const favors = (n(c.favors) === 1 ? 1 : n(c.favors) === 0 ? 0 : pts >= 0 ? 0 : 1) as 0 | 1;
    // Sign follows the side it favors: favors side 0 -> positive points for side 0.
    const signedPts = favors === 0 ? Math.abs(pts) : -Math.abs(pts);
    const adj = capAdjust(base, sum, signedPts);
    sum += adj;
    conditions.push({ text, favors, adjustPct: adj, reason: s(c.reason, 160) || "Adjusted for this condition." });
    if (conditions.length >= 6) break;
  }

  const st = obj(r.stake);
  let stake: VoiceDraft["stake"];
  if (st && ["POINTS", "MONEY", "MEALS", "CENTS"].includes(String(st.type)) && (n(st.amount) ?? 0) > 0) stake = { type: st.type as "POINTS", amount: Math.min(100000, n(st.amount)!), text: s(st.text, 60) || String(st.amount) };

  const lines: VoiceLine[] = [];
  for (const l of arr(r.lines).map(obj)) {
    if (!l || !(VOICE_LINE_KINDS as string[]).includes(String(l.kind))) continue;
    const kind = l.kind as VoiceLineKind;
    const label = s(l.label, 80);
    if (!label) continue;
    const line = n(l.line);
    const subject = s(l.subject, 60);
    const unit = s(l.unit, 30);
    lines.push({
      kind,
      label,
      ...(subject ? { subject } : {}),
      ...(line != null && Math.abs(line) <= 100000 ? { line } : kind === "prop_count" ? { line: 2.5 } : {}),
      ...(unit ? { unit } : {}),
    });
    if (lines.length >= 12) break;
  }
  if (!lines.length) lines.push(format === "yesno" ? { kind: "yesno", label: "Happens" } : { kind: "winner", label: "Winner" });

  const followUps = arr(r.followUps)
    .map(obj)
    .filter(Boolean)
    .map((f, i) => ({ id: s(f!.id, 40) || `q${i + 1}`, question: s(f!.question, 160), options: arr(f!.options).map((o) => s(o, 40)).filter(Boolean).slice(0, 5) }))
    .filter((f) => f.question && f.options.length)
    .slice(0, 3);

  const activity = s(r.activity, 60) || GAME_TYPES.find((g) => g.id === gameType)!.label;
  const title = s(r.title, 120) || (format === "yesno" ? activity : `${sides[0].label} vs ${sides[1].label} · ${activity}`.slice(0, 120));
  const draft: VoiceDraft = { title, activity, gameType, format, sides, ...(record ? { record } : {}), conditions, ...(stake ? { stake } : {}), lines, followUps, source };
  return zVoiceDraft.safeParse(draft).success ? draft : null;
}
