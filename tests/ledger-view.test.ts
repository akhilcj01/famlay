import { describe, expect, it } from "vitest";
import { noticeRefs, collapseJoins, hideAmounts, inboxActorKey, inboxLines, joinedCount, joinedNames, ledgerText, stripEmoji, unreadBadge } from "@/lib/ledger-view";

const at = (m: number) => new Date(Date.UTC(2026, 10, 13, 12, m));
const row = (id: string, type: string, text: string, user: string, m = 0) => ({ id, type, text, createdAt: at(m), user: { id: `u-${user}`, username: user } });

describe("ledger rows (§4.13)", () => {
  it("strips emoji from stored rows", () => {
    expect(stripEmoji("joined \u{1F3C6} QA Crew")).toBe("joined QA Crew");
    expect(stripEmoji("unlocked \u{1F3DF}\u{FE0F} First Call")).toBe("unlocked First Call");
    expect(stripEmoji("unlocked \u{270D}\u{FE0F} Line Maker")).toBe("unlocked Line Maker");
    expect(stripEmoji("plain text")).toBe("plain text");
  });

  it("hides amounts but keeps odds and lines", () => {
    expect(hideAmounts("opened “Steps today” · 100 pts a pick")).toBe("opened “Steps today”");
    expect(hideAmounts("settled “X” · $10 changed hands")).toBe("settled “X”");
    expect(hideAmounts("paid QA D $4.56 · settled up")).toBe("paid QA D · settled up");
    expect(hideAmounts("unmarked paid: still owes QA B $2.41")).toBe("unmarked paid: still owes QA B");
    expect(hideAmounts("owes TJ 2 meals and 41¢")).toBe("owes TJ and");
    expect(hideAmounts("locked Over 24.5 points +110 · O/U 15.5")).toBe("locked Over 24.5 points +110 · O/U 15.5");
    expect(hideAmounts("locked TJ −362 · Winner")).toBe("locked TJ −362 · Winner");
  });

  it("builds the verb half: real minus, no title, no emoji, amounts only when allowed", () => {
    expect(ledgerText("locked TJ -362 · Winner", { amounts: true })).toBe("locked TJ −362 · Winner");
    expect(ledgerText("opened “FC 26 El Clasico” · $10 a pick", { betTitle: "FC 26 El Clasico", amounts: true })).toBe("opened a bet · $10 a pick");
    expect(ledgerText("opened “FC 26 El Clasico” · $10 a pick", { betTitle: "FC 26 El Clasico", amounts: false })).toBe("opened a bet");
    expect(ledgerText("proposed a line: Over 3.5 on “FC 26”", { betTitle: "FC 26", amounts: true })).toBe("proposed a line: Over 3.5");
    expect(ledgerText("opened “Old” · 1 meal a pick", { betTitle: "Old", amounts: true })).toBe("opened a bet · meals, whole units");
    expect(ledgerText("joined \u{1F3C6} QA Crew", { amounts: false })).toBe("joined QA Crew");
    expect(ledgerText("joined", { amounts: false, type: "JOINED" })).toBe("joined Callit");
  });

  it("collapses runs of consecutive joins, and only those", () => {
    const items = [
      row("1", "JOINED", "joined", "QA E", 9),
      row("2", "JOINED", "joined", "QA D", 8),
      row("3", "JOINED", "joined", "QA C", 7),
      row("4", "PICK", "locked TJ +120 · Winner", "Akhil", 6),
      row("5", "JOINED", "joined", "QA B", 5),
      row("6", "GROUP_JOINED", "joined \u{1F3C6} Crew", "QA A", 4),
      row("7", "GROUP_JOINED", "joined Crew", "QA B", 3),
      row("8", "GROUP_JOINED", "joined Other", "QA C", 2),
    ];
    const rows = collapseJoins(items);
    expect(rows.map((r) => r.kind)).toEqual(["joined", "one", "one", "joined", "one"]);
    const first = rows[0];
    if (first.kind !== "joined") throw new Error("expected a run");
    expect(first.items.map((i) => i.id)).toEqual(["1", "2", "3"]);
    expect(first.createdAt).toEqual(at(9));
    expect(first.verb).toBe("joined Callit");
    const grp = rows[3];
    if (grp.kind !== "joined") throw new Error("expected a run");
    expect(grp.verb).toBe("joined Crew");
    expect(collapseJoins([])).toEqual([]);
  });

  it("names a run: two names then a count", () => {
    expect(joinedNames(["QA E", "QA D", "QA C", "QA B", "QA A"])).toBe("QA E, QA D +3");
    expect(joinedNames(["QA E", "QA D"])).toBe("QA E, QA D");
    expect(joinedNames(["QA E", "QA E"])).toBe("QA E");
    expect(joinedCount([{ user: { id: "a" } }, { user: { id: "a" } }, { user: { id: "b" } }])).toBe(2);
  });
});

describe("inbox rows (§4.13)", () => {
  it("writes who + what from the actor and the full question", () => {
    expect(inboxLines({ type: "other_side_taken", title: "AJ took the other s…", body: "AJ locked…", actor: "AJ", question: "AJ vs Rishi threes" })).toEqual({
      who: "AJ",
      primary: "AJ took the other side",
      secondary: "AJ vs Rishi threes",
    });
    expect(inboxLines({ type: "invited_to_bet", title: "TJ invited you", body: "x", actor: "TJ", question: "FC 26" }).primary).toBe("TJ invited you to a bet");
    expect(inboxLines({ type: "friend_joined", title: "Rishi joined Callit", body: "…", actor: "Rishi" })).toMatchObject({ primary: "Rishi joined Callit" });
    expect(inboxLines({ type: "other_side_taken", title: "Someone took it", body: "Body" })).toEqual({ who: null, primary: "Someone took it", secondary: "Body" });
  });

  it("keys the monogram color to the actor id when the dedupe key has it", () => {
    expect(inboxActorKey({ type: "friend_joined", dedupeKey: "friend_joined:me:u42", actor: "Rishi" })).toBe("u42");
    expect(inboxActorKey({ type: "other_side_taken", dedupeKey: "other_side_taken:me:m1:u7", actor: "AJ" })).toBe("u7");
    expect(inboxActorKey({ type: "invited_to_bet", dedupeKey: "invited_to_bet:me:b1", actor: "TJ" })).toBe("TJ");
  });

  it("reads the ids a dedupe key carries", () => {
    expect(noticeRefs("invited_to_bet", "invited_to_bet:me:b1")).toEqual({ betId: "b1" });
    expect(noticeRefs("friend_joined", "friend_joined:me:u2")).toEqual({ actorId: "u2" });
    expect(noticeRefs("other_side_taken", "other_side_taken:me:m1:u3")).toEqual({ marketId: "m1", actorId: "u3" });
    expect(noticeRefs("other_side_taken", "friend_joined:me:u2")).toEqual({});
    expect(noticeRefs("invited_to_bet", null)).toEqual({});
  });

  it("caps the bell count at 9+", () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(-1)).toBeNull();
    expect(unreadBadge(3)).toBe("3");
    expect(unreadBadge(9)).toBe("9");
    expect(unreadBadge(10)).toBe("9+");
  });
});
