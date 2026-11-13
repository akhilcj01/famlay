/**
 * Group-vote settlement. A participant proposes results; everyone with a stake (pickers plus the
 * creator) confirms or disputes. A strict majority of participants confirming settles the bet.
 * Once confirming can no longer reach a majority, the proposal is rejected and the bet is
 * flagged as disputed.
 */
export type VoteChoice = "CONFIRM" | "DISPUTE";
export type Vote = { userId: string; vote: VoteChoice };
export type Tally = {
  status: "OPEN" | "ACCEPTED" | "REJECTED";
  confirms: number;
  disputes: number;
  eligible: number;
  needed: number;
};

export function majorityNeeded(eligible: number): number {
  return Math.floor(Math.max(1, eligible) / 2) + 1;
}

export function tallyVotes(participantIds: string[], votes: Vote[]): Tally {
  const eligible = new Set(participantIds);
  const seen = new Set<string>();
  let confirms = 0;
  let disputes = 0;
  for (const v of votes) {
    if (!eligible.has(v.userId) || seen.has(v.userId)) continue; // one vote each, participants only
    seen.add(v.userId);
    if (v.vote === "CONFIRM") confirms++;
    else disputes++;
  }
  const n = eligible.size;
  const needed = majorityNeeded(n);
  const status = confirms >= needed ? "ACCEPTED" : n - disputes < needed ? "REJECTED" : "OPEN";
  return { status, confirms, disputes, eligible: n, needed };
}
