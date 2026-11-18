import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AGE_ACK_REQUIRED, AGE_ACK_TEXT, AGE_GATE_BLOCKED, AGE_GATE_LABEL, DOB_FUTURE, DOB_INVALID, ageInYears, checkDateOfBirth, isAdult, parseDateOfBirth } from "@/lib/age";
import { signUpSchema } from "@/lib/validation";

/**
 * 18+ date-of-birth gate (team/research/legal-notes.md D.2 / D.4): the pure age math, the zod
 * schema the signup action parses with, and the action itself against the test DB.
 */
const utc = (y: number, m: number, d: number, h = 0, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min));
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** A date of birth `years` years and `days` days before today (UTC), as YYYY-MM-DD. */
function dobYearsAgo(years: number, days = 0): string {
  const now = new Date();
  return iso(new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() - days)));
}

describe("isAdult", () => {
  const now = utc(2026, 11, 13, 15, 30);

  it("is true on the 18th birthday itself, at any time of that UTC day", () => {
    expect(isAdult(utc(2008, 11, 13), now)).toBe(true);
    expect(isAdult(utc(2008, 11, 13), utc(2026, 11, 13, 0, 0))).toBe(true);
    expect(isAdult(utc(2008, 11, 13), utc(2026, 11, 13, 23, 59))).toBe(true);
  });

  it("is false one day short of 18", () => {
    expect(isAdult(utc(2008, 11, 14), now)).toBe(false);
    expect(isAdult(utc(2008, 11, 13), utc(2026, 11, 12, 23, 59))).toBe(false);
  });

  it("is true one day past 18 and for older adults", () => {
    expect(isAdult(utc(2008, 11, 12), now)).toBe(true);
    expect(isAdult(utc(1960, 1, 1), now)).toBe(true);
  });

  it("handles month and year boundaries", () => {
    expect(isAdult(utc(2008, 12, 31), utc(2026, 12, 30))).toBe(false);
    expect(isAdult(utc(2008, 12, 31), utc(2026, 12, 31))).toBe(true);
    expect(isAdult(utc(2008, 1, 1), utc(2025, 12, 31, 23, 59))).toBe(false);
    expect(isAdult(utc(2008, 1, 1), utc(2026, 1, 1))).toBe(true);
  });

  it("leap-day birthday: turns 18 on Mar 1 in a non-leap year", () => {
    const dob = utc(2008, 2, 29);
    expect(isAdult(dob, utc(2026, 2, 28, 23, 59))).toBe(false);
    expect(isAdult(dob, utc(2026, 3, 1))).toBe(true);
  });

  it("leap years: Feb 29 exists, so neighbours and whole-year ages stay exact", () => {
    expect(isAdult(utc(2006, 2, 28), utc(2024, 2, 27))).toBe(false);
    expect(isAdult(utc(2006, 2, 28), utc(2024, 2, 28))).toBe(true);
    expect(isAdult(utc(2006, 3, 1), utc(2024, 2, 29))).toBe(false);
    expect(isAdult(utc(2006, 3, 1), utc(2024, 3, 1))).toBe(true);
    const born0229 = utc(1996, 2, 29);
    expect(ageInYears(born0229, utc(2024, 2, 28))).toBe(27);
    expect(ageInYears(born0229, utc(2024, 2, 29))).toBe(28);
    expect(isAdult(utc(2000, 2, 29), utc(2018, 2, 28))).toBe(false);
    expect(isAdult(utc(2000, 2, 29), utc(2018, 3, 1))).toBe(true);
  });

  it("is false for a future date of birth and for invalid dates", () => {
    expect(isAdult(utc(2026, 11, 14), now)).toBe(false);
    expect(isAdult(utc(2090, 1, 1), now)).toBe(false);
    expect(isAdult(new Date("nope"), now)).toBe(false);
    expect(isAdult(utc(1990, 1, 1), new Date("nope"))).toBe(false);
  });
});

describe("parseDateOfBirth / checkDateOfBirth", () => {
  const now = utc(2026, 11, 13, 9);

  it("parses a strict YYYY-MM-DD to midnight UTC", () => {
    expect(parseDateOfBirth("1990-01-15")?.toISOString()).toBe("1990-01-15T00:00:00.000Z");
    expect(parseDateOfBirth(" 2004-02-29 ")?.toISOString()).toBe("2004-02-29T00:00:00.000Z");
  });

  it("rejects anything that is not a real calendar date", () => {
    for (const bad of ["", "nope", "1990-1-5", "01/15/1990", "1990-02-30", "2023-02-29", "1990-13-01", "1990-00-10", "1990-01-00", "1899-12-31", "1990-01-15T00:00:00Z", "19900115"]) {
      expect(parseDateOfBirth(bad), bad).toBeNull();
      expect(checkDateOfBirth(bad, now), bad).toEqual({ ok: false, error: DOB_INVALID });
    }
  });

  it("separates future, under-18 and adult dates", () => {
    expect(checkDateOfBirth("2026-11-14", now)).toEqual({ ok: false, error: DOB_FUTURE });
    expect(checkDateOfBirth("2008-11-14", now)).toEqual({ ok: false, error: AGE_GATE_BLOCKED });
    expect(checkDateOfBirth("2020-06-01", now)).toEqual({ ok: false, error: AGE_GATE_BLOCKED });
    expect(checkDateOfBirth("2008-11-13", now)).toEqual({ ok: true, dob: utc(2008, 11, 13) });
  });

  it("uses the exact legal copy", () => {
    expect(AGE_GATE_BLOCKED).toBe("You must be 18 or older to use Famlay.");
    expect(AGE_GATE_LABEL).toBe("Enter your date of birth. You must be 18 or older.");
    expect(AGE_ACK_TEXT).toBe(
      "I confirm that I am 18 or older. I understand that Famlay is for entertainment among friends, is not real-money gambling, and does not pay out winnings or process payments. If I choose to track money or meal stakes, those are IOUs I settle outside the app, and I am responsible for following the laws where I live.",
    );
  });
});

describe("signUpSchema", () => {
  const base = { email: "Kid@Example.com", password: "longenough1", username: "Casey", ageConfirmed: "on" };
  const err = (input: Record<string, unknown>) => {
    const r = signUpSchema.safeParse(input);
    return r.success ? null : r.error.issues[0]?.message;
  };

  it("accepts an adult with the box ticked and returns the date of birth as a UTC date", () => {
    const r = signUpSchema.parse({ ...base, dateOfBirth: "1990-01-15" });
    expect(r.dateOfBirth).toBeInstanceOf(Date);
    expect(r.dateOfBirth.toISOString()).toBe("1990-01-15T00:00:00.000Z");
    expect(r.email).toBe("kid@example.com");
  });

  it("accepts someone who turns 18 today and blocks someone who turns 18 tomorrow", () => {
    expect(signUpSchema.safeParse({ ...base, dateOfBirth: dobYearsAgo(18) }).success).toBe(true);
    expect(err({ ...base, dateOfBirth: dobYearsAgo(18, -1) })).toBe(AGE_GATE_BLOCKED);
    expect(err({ ...base, dateOfBirth: dobYearsAgo(10) })).toBe(AGE_GATE_BLOCKED);
  });

  it("requires a date of birth: missing or blank shows the field label, there is no skip", () => {
    expect(err(base)).toBe(AGE_GATE_LABEL);
    expect(err({ ...base, dateOfBirth: "" })).toBe(AGE_GATE_LABEL);
    expect(err({ ...base, dateOfBirth: "   " })).toBe(AGE_GATE_LABEL);
  });

  it("rejects impossible and future dates", () => {
    expect(err({ ...base, dateOfBirth: "1990-02-30" })).toBe(DOB_INVALID);
    expect(err({ ...base, dateOfBirth: "yes I am 18" })).toBe(DOB_INVALID);
    expect(err({ ...base, dateOfBirth: dobYearsAgo(-1) })).toBe(DOB_FUTURE);
  });

  it("requires the acknowledgement box: an adult date alone is not enough", () => {
    const { ageConfirmed: _omit, ...noBox } = base;
    expect(err({ ...noBox, dateOfBirth: "1990-01-15" })).toBe(AGE_ACK_REQUIRED);
    for (const v of ["", "off", "false", "true", "1"]) expect(err({ ...base, dateOfBirth: "1990-01-15", ageConfirmed: v }), v).toBe(AGE_ACK_REQUIRED);
  });
});

// ---- the signup server action, against the throwaway test DB ----

class Redirect extends Error {
  constructor(public to: string) {
    super(`redirect:${to}`);
  }
}
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Redirect(to);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000", "user-agent": "vitest" }),
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
}));
vi.mock("@/lib/ratelimit", async (orig) => ({ ...(await orig<typeof import("@/lib/ratelimit")>()), enforce: async () => {}, clientIp: async () => "test" }));

describe("signUpAction", () => {
  const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
  const tag = `ag${Date.now().toString(36)}`;
  let n = 0;
  const fd = (over: Record<string, string | null>) => {
    n += 1;
    const f = new FormData();
    const fields: Record<string, string | null> = {
      username: `${tag}u${n}`,
      email: `${tag}u${n}@age.test`,
      password: "longenough1",
      dateOfBirth: "1990-01-15",
      ageConfirmed: "on",
      next: "/",
      ...over,
    };
    for (const [k, v] of Object.entries(fields)) if (v !== null) f.set(k, v);
    return f;
  };
  const byEmail = (f: FormData) => db.user.findUnique({ where: { email: String(f.get("email")) } });
  const run = async (f: FormData) => {
    const { signUpAction } = await import("@/app/actions");
    try {
      return { result: await signUpAction(undefined, f), redirect: null as string | null };
    } catch (e) {
      if (e instanceof Redirect) return { result: undefined, redirect: e.to };
      throw e;
    }
  };

  beforeEach(() => jar.clear());
  afterAll(async () => {
    await db.user.deleteMany({ where: { email: { endsWith: "@age.test" } } });
    await db.$disconnect();
  });

  it("creates the account for an adult and stores the date of birth and the confirmation time", async () => {
    const f = fd({});
    const before = Date.now();
    const r = await run(f);
    expect(r.redirect).toBe("/");
    const u = await byEmail(f);
    expect(u?.dateOfBirth?.toISOString()).toBe("1990-01-15T00:00:00.000Z");
    expect(u?.ageConfirmedAt).toBeInstanceOf(Date);
    expect(u!.ageConfirmedAt!.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(jar.size).toBe(2); // signed in: the session, and the mark that this device has signed in before
  });

  it("under 18: returns the D.4 line, creates no account and no session", async () => {
    const f = fd({ dateOfBirth: dobYearsAgo(18, -1) });
    const r = await run(f);
    expect(r.redirect).toBeNull();
    expect(r.result?.error).toBe(AGE_GATE_BLOCKED);
    expect(await byEmail(f)).toBeNull();
    expect(jar.size).toBe(0);
  });

  it("no date of birth, a future date, or an unticked box: no account", async () => {
    for (const [over, message] of [
      [{ dateOfBirth: null }, AGE_GATE_LABEL],
      [{ dateOfBirth: dobYearsAgo(-2) }, DOB_FUTURE],
      [{ dateOfBirth: "2001-02-30" }, DOB_INVALID],
      [{ ageConfirmed: null }, AGE_ACK_REQUIRED],
    ] as const) {
      const f = fd(over);
      const r = await run(f);
      expect(r.result?.error, JSON.stringify(over)).toBe(message);
      expect(await byEmail(f)).toBeNull();
    }
    expect(jar.size).toBe(0);
  });

  it("existing accounts without a date of birth (and demo users) are still valid rows", async () => {
    const name = `${tag}legacy`;
    const u = await db.user.create({ data: { username: name, usernameKey: name, email: `${name}@age.test` } });
    expect(u.dateOfBirth).toBeNull();
    expect(u.ageConfirmedAt).toBeNull();
  });

  it("the session user select never carries the date of birth", async () => {
    const { publicUserSelect } = await import("@/lib/auth");
    expect(Object.keys(publicUserSelect)).not.toContain("dateOfBirth");
    expect(Object.keys(publicUserSelect)).not.toContain("ageConfirmedAt");
  });
});

import { BOOKS_MIN_AGE, booksAccess } from "@/lib/age";

describe("sportsbook content is for 21 and over", () => {
  const now = new Date("2026-11-16T12:00:00Z");
  const born = (iso: string) => ({ dateOfBirth: new Date(iso), booksAgeAt: null });

  it("goes by the date of birth when there is one", () => {
    expect(BOOKS_MIN_AGE).toBe(21);
    expect(booksAccess(born("2005-11-16T00:00:00Z"), now)).toBe("yes");
    expect(booksAccess(born("2005-11-17T00:00:00Z"), now)).toBe("no");
    expect(booksAccess(born("2007-01-01T00:00:00Z"), now)).toBe("no");
    expect(booksAccess(born("1990-06-01T00:00:00Z"), now)).toBe("yes");
    expect(booksAccess(born("2030-01-01T00:00:00Z"), now)).toBe("no");
  });

  it("cannot be overridden by a confirmation when the date of birth says under 21", () => {
    expect(booksAccess({ dateOfBirth: new Date("2007-01-01T00:00:00Z"), booksAgeAt: new Date() }, now)).toBe("no");
  });

  it("asks an account with no date of birth to confirm once", () => {
    expect(booksAccess({ dateOfBirth: null, booksAgeAt: null }, now)).toBe("confirm");
    expect(booksAccess({ dateOfBirth: null, booksAgeAt: new Date("2026-11-01T00:00:00Z") }, now)).toBe("yes");
    expect(booksAccess({ dateOfBirth: new Date("not a date"), booksAgeAt: null }, now)).toBe("confirm");
  });
});
