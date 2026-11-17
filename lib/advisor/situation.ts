/**
 * What is happening in a real game right now, read from the scores feed's game page: where the
 * ball is, the drive in progress, how each side's drives have gone so far (and how the offense has
 * done from this part of the field, and what the defense has given up there), the last few plays,
 * and who is leading the box score. It only knows this game: season-long tendencies are not in the feed. Pure and defensive: any sport, any missing piece is just left
 * out. This is the "what usually happens from here" half of the advisor; the other half is prices.
 */
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}.` : s);

export type DriveTally = { team: string; drives: number; touchdowns: number; fieldGoals: number; punts: number; turnovers: number; other: number };
export type Situation = {
  /** "2nd & 1 at SMU 40", when a drive is in progress. */
  spot: string | null;
  /** Team with the ball (abbreviation). */
  offense: string | null;
  yardsToEndzone: number | null;
  /** Down and yards to go right now, the side defending, and how far from the end zone this drive began. */
  down: number | null;
  toGo: number | null;
  defense: string | null;
  driveStart: number | null;
  /** "5 plays, 19 yards, 2:06". */
  drive: string | null;
  /** Finished drives per team, this game. */
  tallies: DriveTally[];
  /**
   * The offense's finished drives this game that started in the same part of the field as this one.
   * In a two-team game that is also exactly what this defense has given up from there.
   */
  fromHere: { zone: string; offense: DriveTally | null } | null;
  /** Most recent last. */
  recent: string[];
  /** "SMU passing: K. Jennings 12/15, 140 yds". */
  leaders: string[];
  /** Points by each side over the last stretch of plays (court and rink sports): "last 20 plays: BOS 12, LAL 4". */
  run: string | null;
};

const ZONES: [number, string][] = [
  [20, "inside the opponent's 20"],
  [50, "between midfield and the opponent's 20"],
  [80, "between its own 20 and midfield"],
  [101, "inside its own 20"],
];
const zoneOf = (toEndzone: number | null) => (toEndzone == null ? null : (ZONES.find(([max]) => toEndzone < max)?.[1] ?? null));

function resultOf(d: Json): keyof Omit<DriveTally, "team" | "drives"> {
  const r = `${str(d.displayResult)} ${str(d.result)} ${str(d.shortDisplayResult)}`.toLowerCase();
  if (/touchdown|\btd\b/.test(r) && !/int|fumble|turnover|return/.test(r)) return "touchdowns";
  if (/field goal|\bfg\b/.test(r) && !/miss|block/.test(r)) return "fieldGoals";
  if (/punt/.test(r)) return "punts";
  if (/int|fumble|downs|turnover|safety/.test(r)) return "turnovers";
  return "other";
}

const startToEndzone = (d: Json): number | null => {
  const first = obj(arr(d.plays)[0]);
  return num(obj(first.start).yardsToEndzone);
};

function tally(team: string, drives: Json[]): DriveTally {
  const t: DriveTally = { team, drives: drives.length, touchdowns: 0, fieldGoals: 0, punts: 0, turnovers: 0, other: 0 };
  for (const d of drives) t[resultOf(d)]++;
  return t;
}

export function situationOf(json: unknown): Situation {
  const root = obj(json);
  const out: Situation = { spot: null, offense: null, yardsToEndzone: null, down: null, toGo: null, defense: null, driveStart: null, drive: null, tallies: [], fromHere: null, recent: [], leaders: [], run: null };

  // ---- football: drives ----
  const drives = obj(root.drives);
  const current = obj(drives.current);
  const all = arr(drives.previous).map(obj);
  const teamOf = (d: Json) => str(obj(d.team).abbreviation) || str(obj(d.team).shortDisplayName) || str(obj(d.team).displayName);
  const curId = str(current.id);
  // The feed lists the drive in progress among the "previous" ones too; a finished drive has a result.
  const done = all.filter((d) => str(d.id) !== curId && (str(d.displayResult) || str(d.result)));
  const teams = [...new Set(all.map(teamOf).filter(Boolean))];
  out.tallies = teams.map((t) => tally(t, done.filter((d) => teamOf(d) === t))).filter((t) => t.drives > 0);
  if (curId) {
    const plays = arr(current.plays).map(obj);
    const last = obj(plays[plays.length - 1]);
    const end = obj(last.end);
    out.offense = teamOf(current) || null;
    out.spot = str(end.downDistanceText) || str(obj(last.start).downDistanceText) || null;
    out.yardsToEndzone = num(end.yardsToEndzone) ?? num(obj(last.start).yardsToEndzone);
    out.drive = str(current.description) || null;
    const whole = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x > 0 ? x : null);
    out.down = whole(end.down) ?? whole(obj(last.start).down);
    out.toGo = whole(end.distance) ?? whole(obj(last.start).distance);
    out.defense = teams.find((t) => t !== out.offense) ?? null;
    out.driveStart = startToEndzone(current);
    const zone = zoneOf(startToEndzone(current));
    if (zone && out.offense) {
      const same = (d: Json) => zoneOf(startToEndzone(d)) === zone;
      const mine = done.filter((d) => teamOf(d) === out.offense && same(d));
      out.fromHere = { zone, offense: mine.length ? tally(out.offense, mine) : null };
    }
  }

  // ---- the last few plays (football drives, or the flat play list of other sports) ----
  const flat = arr(root.plays).map(obj);
  // The drive in progress is read from "current", which is the fresher copy of it.
  const plays = flat.length ? flat : [...all.filter((d) => str(d.id) !== curId), ...(curId ? [current] : [])].flatMap((d) => arr(d.plays).map(obj));
  out.recent = plays
    .slice(-6)
    .map((p) => {
      const clock = str(obj(p.clock).displayValue);
      const text = str(p.text).replace(/\s+/g, " ");
      return text ? clip(`${clock && !text.startsWith("(") ? `${clock} ` : ""}${text}`, 150) : "";
    })
    .filter(Boolean);

  // ---- a scoring run, where the plays carry a running score ----
  if (flat.length >= 12) {
    const from = flat[Math.max(0, flat.length - 21)];
    const to = flat[flat.length - 1];
    const comps = arr(obj(arr(obj(root.header).competitions)[0]).competitors).map(obj);
    const ab = (side: string) => str(obj(comps.find((c) => str(c.homeAway) === side)?.team).abbreviation) || side;
    const dh = (num(to.homeScore) ?? 0) - (num(from.homeScore) ?? 0);
    const da = (num(to.awayScore) ?? 0) - (num(from.awayScore) ?? 0);
    if (num(to.homeScore) != null && dh + da > 0) out.run = `last 20 plays: ${ab("home")} ${dh}, ${ab("away")} ${da}`;
  }

  // ---- box score leaders ----
  for (const t of arr(root.leaders).map(obj)) {
    const team = str(obj(t.team).abbreviation);
    for (const cat of arr(t.leaders).map(obj).slice(0, 3)) {
      const top = obj(arr(cat.leaders)[0]);
      const who = str(obj(top.athlete).shortName) || str(obj(top.athlete).displayName);
      const line = str(top.displayValue);
      if (team && who && line) out.leaders.push(clip(`${team} ${str(cat.displayName) || str(cat.name)}: ${who} ${line}`, 110));
    }
  }
  out.leaders = out.leaders.slice(0, 6);
  return out;
}

const tallyText = (t: DriveTally) => {
  const parts = [t.touchdowns && `${t.touchdowns} TD`, t.fieldGoals && `${t.fieldGoals} FG`, t.punts && `${t.punts} punt${t.punts === 1 ? "" : "s"}`, t.turnovers && `${t.turnovers} turnover${t.turnovers === 1 ? "" : "s"}`, t.other && `${t.other} other`].filter(Boolean);
  return `${t.drives} drive${t.drives === 1 ? "" : "s"}: ${parts.join(", ") || "none finished"}`;
};

/** The situation as short plain lines, for the model and for showing the user what was looked at. */
export function situationLines(s: Situation): string[] {
  const out: string[] = [];
  if (s.spot) out.push(`${s.offense ?? "Offense"} has the ball, ${s.spot}${s.yardsToEndzone != null ? ` (${s.yardsToEndzone} yards from the end zone)` : ""}`);
  if (s.drive) out.push(`This drive so far: ${s.drive}`);
  for (const t of s.tallies) out.push(`${t.team} finished drives this game, ${tallyText(t)}`);
  if (s.fromHere?.offense) out.push(`${s.fromHere.offense.team} drives that started ${s.fromHere.zone}, ${tallyText(s.fromHere.offense)}`);
  if (s.run) out.push(`Scoring, ${s.run}`);
  out.push(...s.leaders);
  return out;
}

/**
 * What is known about the two teams going in: records (overall, home and road), their record
 * against the spread, the season series, and who is hurt. From the same free game page, any sport.
 * This is what lets the advisor say more than "the price is fair".
 */
export function backgroundLines(json: unknown): string[] {
  const root = obj(json);
  const out: string[] = [];
  const comps = arr(obj(arr(obj(root.header).competitions)[0]).competitors).map(obj);
  for (const c of comps) {
    const team = str(obj(c.team).abbreviation);
    const recs = arr(c.record).map(obj);
    const rec = (type: string) => str(recs.find((r) => str(r.type) === type)?.summary);
    const split = str(c.homeAway) === "home" ? rec("home") : rec("road");
    if (team && rec("total")) out.push(clip(`${team} record: ${rec("total")}${split ? ` (${split} ${str(c.homeAway) === "home" ? "at home" : "on the road"})` : ""}`, 90));
  }
  for (const t of arr(root.againstTheSpread).map(obj)) {
    const team = str(obj(t.team).abbreviation);
    const ats = arr(t.records).map(obj).find((r) => /against the spread|ats/i.test(`${str(r.type)} ${str(r.name)} ${str(r.displayName)}`));
    const summary = str(ats?.summary) || str(ats?.displayValue);
    if (team && summary) out.push(clip(`${team} against the spread this season: ${summary}`, 90));
  }
  const series = str(obj(arr(root.seasonseries)[0]).summary);
  if (series) out.push(clip(`Season series: ${series}`, 90));
  for (const g of arr(root.injuries).map(obj)) {
    const team = str(obj(g.team).abbreviation);
    const hurt = arr(g.injuries)
      .map(obj)
      .map((i) => ({ who: str(obj(i.athlete).displayName), status: str(i.status), what: str(obj(i.details).type), back: str(obj(i.details).returnDate) }))
      .filter((i) => i.who && /out|doubtful|questionable|day-to-day|injured reserve/i.test(i.status))
      .slice(0, 6);
    if (team && hurt.length) out.push(clip(`${team} injuries: ${hurt.map((i) => `${i.who} (${i.status.toLowerCase()}${i.what ? `, ${i.what.toLowerCase()}` : ""})`).join("; ")}`, 300));
  }
  return out;
}
