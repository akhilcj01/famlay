import { describe, expect, it } from "vitest";
import { majorityNeeded, tallyVotes } from "@/lib/votes";

describe("settlement votes", () => {
  it("needs a strict majority of participants", () => {
    expect(majorityNeeded(1)).toBe(1);
    expect(majorityNeeded(2)).toBe(2);
    expect(majorityNeeded(3)).toBe(2);
    expect(majorityNeeded(4)).toBe(3);
    expect(majorityNeeded(5)).toBe(3);
  });

  it("accepts once a majority confirms", () => {
    const ppl = ["a", "b", "c", "d"];
    expect(tallyVotes(ppl, [{ userId: "a", vote: "CONFIRM" }]).status).toBe("OPEN");
    expect(tallyVotes(ppl, [{ userId: "a", vote: "CONFIRM" }, { userId: "b", vote: "CONFIRM" }]).status).toBe("OPEN");
    const t = tallyVotes(ppl, ["a", "b", "c"].map((userId) => ({ userId, vote: "CONFIRM" as const })));
    expect(t).toMatchObject({ status: "ACCEPTED", confirms: 3, needed: 3, eligible: 4 });
  });

  it("rejects as soon as a majority is out of reach", () => {
    const ppl = ["a", "b", "c", "d"];
    const t = tallyVotes(ppl, [
      { userId: "a", vote: "CONFIRM" },
      { userId: "b", vote: "DISPUTE" },
      { userId: "c", vote: "DISPUTE" },
    ]);
    expect(t.status).toBe("REJECTED");
    // head-to-head: one dispute kills it
    expect(tallyVotes(["a", "b"], [{ userId: "a", vote: "CONFIRM" }, { userId: "b", vote: "DISPUTE" }]).status).toBe("REJECTED");
  });

  it("ignores outsiders and double votes", () => {
    const t = tallyVotes(
      ["a", "b", "c"],
      [
        { userId: "a", vote: "CONFIRM" },
        { userId: "a", vote: "CONFIRM" },
        { userId: "zed", vote: "CONFIRM" },
      ],
    );
    expect(t).toMatchObject({ status: "OPEN", confirms: 1 });
  });

  it("a solo bet settles on the proposer's own confirm", () => {
    expect(tallyVotes(["a"], [{ userId: "a", vote: "CONFIRM" }]).status).toBe("ACCEPTED");
  });
});
