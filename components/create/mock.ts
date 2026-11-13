import type { CreateDraft, CreateMicProps, SlotStatusMap } from "./types";

/**
 * Mock create states for /new/preview and design review. AJ vs TJ one-on-one: AJ has won 8 of the
 * last 10, but he's playing on one foot, so the chance lands at 38/62. No stakes beyond points.
 */
export type CreateMock = { label: string; transcript: string; mic: CreateMicProps; draft: Partial<CreateDraft>; status: SlotStatusMap };

const sides: CreateDraft["sides"] = [
  { id: "aj", label: "AJ", people: ["AJ"] },
  { id: "tj", label: "TJ", people: ["TJ"] },
];
const record: CreateDraft["record"] = { holder: "aj", wins: 8, n: 10, text: "AJ has beat TJ eight out of ten times" };
const modifiers: CreateDraft["modifiers"] = [{ id: "m1", text: "AJ on one foot", side: "aj", direction: "hurts" }];
const chance: CreateDraft["chance"] = { bySide: [{ side: "aj", pct: 38 }, { side: "tj", pct: 62 }], source: "ai", reasoning: "8 of 10 starts AJ at 75%, one foot drops him to 38%" };
const lines = (picked: string[]): CreateDraft["lines"] => [
  { id: "winner", label: "Winner", kind: "winner", odds: { aj: "+163", tj: "−163" }, selected: picked.includes("winner") },
  { id: "total", label: "Total points", kind: "total", value: 21.5, selected: picked.includes("total") },
  { id: "three", label: "AJ makes a three", kind: "prop", selected: picked.includes("three") },
  { id: "margin", label: "Win by 3+", kind: "spread", selected: picked.includes("margin") },
  { id: "foul", label: "TJ says ‘foul’", kind: "total", value: 4.5, selected: picked.includes("foul") },
];
const base: Partial<CreateDraft> = { title: "AJ vs TJ, one-on-one to 11", category: "pickup_basketball", game: "One-on-one to 11, make it take it", source: "ai" };
const said = "AJ versus TJ one on one to eleven. AJ's beat him eight out of ten but he's playing on one foot";

export const CREATE_MOCKS = {
  empty: { label: "Empty", transcript: "", mic: { state: "idle" }, draft: {}, status: {} },
  filling: {
    label: "Filling, mid-dictation",
    transcript: "AJ versus TJ one on one to eleven. AJ's beat him eight out of",
    mic: { state: "listening", level: 0.55, seconds: 7 },
    draft: { ...base, sides, lines: [] },
    status: { bet: "filled", who: "filling", chances: "empty", lines: "empty" },
  },
  filled: {
    label: "Filled",
    transcript: said,
    mic: { state: "idle" },
    draft: { ...base, sides, record, modifiers, chance, lines: lines(["winner"]), stake: { type: "CENTS", amount: 100 } },
    status: { bet: "filled", who: "filled", chances: "filled", lines: "filled", stake: "filled" },
  },
  followup: {
    label: "Follow-up question",
    transcript: `${said}. Over under on points too`,
    mic: { state: "idle" },
    draft: {
      ...base,
      sides,
      record,
      modifiers,
      chance,
      lines: lines(["winner"]),
      followUp: { id: "f1", question: "How tall is TJ next to AJ?", answerType: "choice", suggestions: ["Shorter", "About the same", "Taller"] },
    },
    status: { bet: "filled", who: "filled", chances: "filled", lines: "filling" },
  },
  lines: {
    label: "Lines, parlay",
    transcript: said,
    mic: { state: "idle" },
    draft: { ...base, sides, record, modifiers, chance: { ...chance, source: "user", reasoning: undefined, bySide: [{ side: "aj", pct: 30 }, { side: "tj", pct: 70 }] }, lines: lines(["winner", "total", "foul"]), stake: { type: "CENTS", amount: 100 } },
    status: { bet: "filled", who: "filled", chances: "filled", lines: "filled", stake: "filled" },
  },
} satisfies Record<string, CreateMock>;

export type CreateMockKey = keyof typeof CREATE_MOCKS;
export const CREATE_MOCK_KEYS = Object.keys(CREATE_MOCKS) as CreateMockKey[];
