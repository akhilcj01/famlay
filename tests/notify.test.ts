import { describe, expect, it } from "vitest";
import { ACTIVATION_NOTICE_TYPES, clip, selectFriendJoined, selectInvitedToBet, selectOtherSideTaken } from "@/lib/notify";

const bet = { id: "b1", slug: "abc1234", title: "TJ vs Akhil · 15 free throws each", creatorId: "tj", status: "OPEN" };

describe("activation notifications (R13 §4)", () => {
  it("uses only the three catalog types", () => {
    expect([...ACTIVATION_NOTICE_TYPES]).toEqual(["invited_to_bet", "friend_joined", "other_side_taken", "result_proposed", "bet_settled"]);
  });

  it("invited_to_bet: known invitees without a pick, once per (user, bet), only while open", () => {
    const n = selectInvitedToBet({ bet, creatorName: "TJ", invitees: ["tj", "aj", "aj", "rishi", "sam"], pickedUserIds: ["sam"] });
    expect(n.map((x) => x.userId)).toEqual(["aj", "rishi"]);
    expect(n[0]).toMatchObject({ type: "invited_to_bet", dedupeKey: "invited_to_bet:aj:b1", link: "/b/abc1234", title: "TJ invited you" });
    expect(selectInvitedToBet({ bet: { ...bet, status: "SETTLED" }, creatorName: "TJ", invitees: ["aj"], pickedUserIds: [] })).toEqual([]);
  });

  it("friend_joined: to the inviter only, never self or demo", () => {
    const n = selectFriendJoined({ newUser: { id: "new", username: "Maya" }, inviterId: "tj" });
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ userId: "tj", dedupeKey: "friend_joined:tj:new", title: "Maya joined Famlay", link: "/rivals/new" });
    expect(selectFriendJoined({ newUser: { id: "new", username: "Maya" }, inviterId: null })).toEqual([]);
    expect(selectFriendJoined({ newUser: { id: "tj", username: "TJ" }, inviterId: "tj" })).toEqual([]);
    expect(selectFriendJoined({ newUser: { id: "d", username: "Demo", isDemo: true }, inviterId: "tj" })).toEqual([]);
  });

  it("other_side_taken: opposing pickers only, never the same side; key is (user, market, opposer)", () => {
    const prior = [
      { userId: "aj", outcomeId: "o1", side: "TJ" },
      { userId: "rishi", outcomeId: "o2", side: "Akhil" },
    ];
    const n = selectOtherSideTaken({ bet, marketId: "m1", actor: { id: "maya", username: "Maya" }, actorOutcomeId: "o2", actorSide: "Akhil", priorPicks: prior });
    expect(n.map((x) => x.userId)).toEqual(["aj"]); // rishi is on Maya's side: no push; tj isn't first-counterparty anymore
    expect(n[0]).toMatchObject({ dedupeKey: "other_side_taken:aj:m1:maya", body: "Your TJ is live. Two sides, one ledger." });
  });

  it("other_side_taken: the creator hears about their first counterparty only", () => {
    const first = selectOtherSideTaken({ bet, marketId: "m1", actor: { id: "aj", username: "AJ" }, actorOutcomeId: "o1", actorSide: "TJ", priorPicks: [] });
    expect(first.map((x) => x.userId)).toEqual(["tj"]);
    const second = selectOtherSideTaken({ bet, marketId: "m1", actor: { id: "rishi", username: "Rishi" }, actorOutcomeId: "o1", actorSide: "TJ", priorPicks: [{ userId: "aj", outcomeId: "o1", side: "TJ" }] });
    expect(second).toEqual([]); // same side as AJ, creator already told
    const own = selectOtherSideTaken({ bet, marketId: "m1", actor: { id: "tj", username: "TJ" }, actorOutcomeId: "o1", actorSide: "TJ", priorPicks: [] });
    expect(own).toEqual([]);
  });

  it("keeps catalog lengths (title ≤ 30, body ≤ 90)", () => {
    const long = { ...bet, title: "x".repeat(200) };
    const n = [
      ...selectInvitedToBet({ bet: long, creatorName: "A very long username here", invitees: ["aj"], pickedUserIds: [] }),
      ...selectFriendJoined({ newUser: { id: "n", username: "Someone with a long name" }, inviterId: "tj" }),
      ...selectOtherSideTaken({ bet: long, marketId: "m", actor: { id: "a", username: "Longusername12345" }, actorOutcomeId: "o", actorSide: "Over 15.5", priorPicks: [] }),
    ];
    for (const x of n) {
      expect(x.title.length).toBeLessThanOrEqual(30);
      expect(x.body.length).toBeLessThanOrEqual(90);
    }
    expect(clip("abcdef", 4)).toBe("abc…");
  });
});
