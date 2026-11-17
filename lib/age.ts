/**
 * 18+ age gate (team/research/legal-notes.md D.2 and D.4). Pure: no I/O, no server-only imports,
 * so the signup form, the zod schema and the tests all share it.
 *
 * Everything is computed in UTC on the server. The date of birth is a calendar date, stored as
 * midnight UTC of that day. It is private: never select it into a public or share payload.
 */
export const MIN_AGE = 18;

/** D.4 input label for the date-of-birth field. */
export const AGE_GATE_LABEL = "Enter your date of birth. You must be 18 or older.";
/** D.4 blocked line, shown when the date of birth fails the 18+ check. */
export const AGE_GATE_BLOCKED = "You must be 18 or older to use Callit.";
/** D.2 onboarding acknowledgement: a required checkbox that is never pre-checked. */
export const AGE_ACK_TEXT =
  "I confirm that I am 18 or older. I understand that Callit is for entertainment among friends, is not real-money gambling, and does not pay out winnings or process payments. If I choose to track money or meal stakes, those are IOUs I settle outside the app, and I am responsible for following the laws where I live.";
export const AGE_ACK_REQUIRED = "Tick the box to confirm you are 18 or older.";
export const DOB_INVALID = "Enter a real date of birth.";
export const DOB_FUTURE = "Date of birth can't be in the future.";

const EARLIEST_YEAR = 1900;

/**
 * Strict `YYYY-MM-DD` (what `<input type="date">` submits) to midnight UTC of that day.
 * null for anything that is not a real calendar date (2023-02-30, 2023-13-01, free text).
 */
export function parseDateOfBirth(raw: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < EARLIEST_YEAR) return null;
  const date = new Date(Date.UTC(y, mo - 1, d));
  // Date.UTC rolls 02-30 over into March; a real date survives the round trip unchanged.
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
}

/** Whole years between the UTC calendar dates of `dob` and `now` (negative for a future dob). */
export function ageInYears(dob: Date, now: Date): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const beforeBirthday =
    now.getUTCMonth() < dob.getUTCMonth() || (now.getUTCMonth() === dob.getUTCMonth() && now.getUTCDate() < dob.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/**
 * True when someone born on `dob` is at least 18 on the UTC calendar date of `now`.
 * The 18th birthday itself counts. A Feb 29 birthday turns 18 on Mar 1 in a non-leap year
 * (the stricter reading). A date of birth after `now` is never an adult.
 */
export function isAdult(dob: Date, now: Date): boolean {
  if (Number.isNaN(dob.getTime()) || Number.isNaN(now.getTime())) return false;
  if (dob.getTime() > now.getTime()) return false;
  return ageInYears(dob, now) >= MIN_AGE;
}

export type DobCheck = { ok: true; dob: Date } | { ok: false; error: string };

/** The whole signup rule for a submitted date of birth: a real date, not in the future, 18+. */
export function checkDateOfBirth(raw: string, now: Date): DobCheck {
  const dob = parseDateOfBirth(raw);
  if (!dob) return { ok: false, error: DOB_INVALID };
  if (dob.getTime() > now.getTime()) return { ok: false, error: DOB_FUTURE };
  if (!isAdult(dob, now)) return { ok: false, error: AGE_GATE_BLOCKED };
  return { ok: true, dob };
}

/** Sportsbook prices, parlays and price advice are for 21 and over, the age most US states set for sports betting. */
export const BOOKS_MIN_AGE = 21;

/**
 * May this person see sportsbook content? From their date of birth when there is one; an account
 * with none (from before the age gate) has to confirm once. "no" is final until a birthday.
 */
export function booksAccess(u: { dateOfBirth: Date | null; booksAgeAt: Date | null }, now: Date): "yes" | "confirm" | "no" {
  if (u.dateOfBirth && !Number.isNaN(u.dateOfBirth.getTime())) return u.dateOfBirth.getTime() <= now.getTime() && ageInYears(u.dateOfBirth, now) >= BOOKS_MIN_AGE ? "yes" : "no";
  return u.booksAgeAt ? "yes" : "confirm";
}

/** One line shown wherever sportsbook prices are. */
export const GAMBLING_HELP = "21+ where legal. Gambling problem? Call or text 1-800-GAMBLER.";
