import { describe, expect, it } from "vitest";
import { applyContextEstimate } from "@/lib/voice/context";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { gameSize } from "@/lib/voice/teams";
import { zVoiceBetParse } from "@/lib/voice/types";

/**
 * Teams of any size in the rules parser (lib/voice/teams.ts): N against N, spoken team names, the
 * in-game club or country a team plays as, and the instant estimate for team bets
 * (lib/voice/context.ts). The owner's case is a 2v2 FIFA game between "Team RN" and "Team RH".
 */
const ME = { me: "Rohan", friends: [] as string[] };
const CREW = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
const OWNER =
  "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh. Team RN is Rohan and Nihal, team RH is Roshan and Hitesh. Rohan has played about 200 games and won 120. Nihal has played 50 and won 15. Roshan has played 300 and won 200, Hitesh has played 20 and won 5. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina.";
const RN = { label: "Team RN", members: ["Rohan", "Nihal"] };
const RH = { label: "Team RH", members: ["Roshan", "Hitesh"] };
const PAIRS = [
  { label: "Rohan + Nihal", members: ["Rohan", "Nihal"] },
  { label: "Roshan + Hitesh", members: ["Roshan", "Hitesh"] },
];

describe("the owner's 2v2 FIFA case, rules only", () => {
  const p = parseVoiceBet(OWNER, ME);
  it("reads two named teams with their people, the format and the game", () => {
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    expect(p.behavior).toBe("create");
    expect(p.sides).toEqual([RN, RH]);
    expect([p.activity, p.game]).toEqual(["fifa", "2v2"]);
    expect(p.record).toBeNull();
  });
  it("puts Colombia and Argentina on the teams, never as sides", () => {
    expect(p.teams).toEqual(expect.arrayContaining([{ side: "Team RH", label: "Colombia" }, { side: "Team RN", label: "Argentina" }]));
    expect(p.teams).toHaveLength(2);
    expect(p.sides.map((s) => s.label)).not.toContain("Colombia");
  });
  it("does not come out 50/50 and says why", () => {
    expect(p.chanceSource).toBe("ai");
    expect(p.chance).not.toBe(0.5);
    expect(p.chance).toBeGreaterThan(0.5);
    expect(p.chanceOn).toBe("Team RN");
    expect(p.lines[0].sides.map((s) => s.label)).toEqual(["Team RN", "Team RH"]);
    expect(p.lines[0].sides[0].chance + p.lines[0].sides[1].chance).toBeCloseTo(1, 6);
    for (const said of ["Rohan 120 of 200", "Nihal 15 of 50", "Roshan 200 of 300", "Hitesh 5 of 20", "Argentina", "Colombia"]) expect(p.reasoning).toContain(said);
  });
  it("reads the same bet from lowercase, unpunctuated speech", () => {
    const spoken = OWNER.toLowerCase().replace(/[.,]/g, "");
    const q = parseVoiceBet(spoken, ME);
    expect(q.sides).toEqual([RN, RH]);
    expect(q.teams).toHaveLength(2);
    expect(q.chance).toBe(p.chance);
  });
  it("and from a rambling retelling that names the teams late", () => {
    const q = parseVoiceBet(
      "so we're playing fifa two v two it's me and nihal on one team and roshan and hitesh on the other we're calling ourselves team rn and they're team rh they picked colombia and we're argentina i've played like 200 games and won maybe 120 nihal is newer he's played 50 and only won 15 roshan is the best out of all of us he's played 300 and won 200 hitesh barely plays he's 5 for 20",
      ME,
    );
    expect(q.sides).toEqual([RN, RH]);
    expect(q.teams).toEqual(expect.arrayContaining([{ side: "Team RH", label: "Colombia" }, { side: "Team RN", label: "Argentina" }]));
    expect(q.game).toBe("2v2");
    expect(q.chanceSource).toBe("ai");
    expect(q.reasoning).toContain("Hitesh 5 of 20");
  });
});

describe("two against two, however it is said", () => {
  const cases: [string, string][] = [
    ["2v2", "2v2 FIFA, Rohan and Nihal vs Roshan and Hitesh"],
    ["2 v 2", "2 v 2 fifa, Rohan and Nihal vs Roshan and Hitesh"],
    ["two on two", "two on two fifa Rohan and Nihal against Roshan and Hitesh"],
    ["two v two", "two v two fifa Rohan and Nihal against Roshan and Hitesh"],
    ["2 versus 2", "2 versus 2 FIFA. Rohan and Nihal against Roshan and Hitesh"],
    ["me and a friend", "me and Nihal against Roshan and Hitesh in FIFA"],
  ];
  for (const [kind, text] of cases) {
    it(kind, () => {
      const p = parseVoiceBet(text, ME);
      expect(p.sides).toEqual(PAIRS);
      expect(p.game).toBe("2v2");
      expect(p.behavior).toBe("create");
      expect(p.lines[0].sides.map((s) => s.label)).toEqual(["Rohan + Nihal", "Roshan + Hitesh"]);
    });
  }
});

describe("named teams", () => {
  it("team X vs team Y, rosters given afterwards", () => {
    const p = parseVoiceBet("team RN vs team RH in fifa. Team RN is Rohan and Nihal. Team RH is Roshan and Hitesh.", ME);
    expect(p.sides).toEqual([RN, RH]);
    expect(p.game).toBe("2v2");
    expect(p.teams).toBeNull();
  });
  it("the bare name works once the team was introduced, and the club lands on the team", () => {
    const p = parseVoiceBet("FIFA tonight, team RN vs team RH. RN is Rohan and Nihal, RH is Roshan and Hitesh. RH are playing as Colombia and RN are Argentina", ME);
    expect(p.sides).toEqual([RN, RH]);
    expect(p.teams).toEqual([{ side: "Team RH", label: "Colombia" }, { side: "Team RN", label: "Argentina" }]);
  });
  it("teams introduced after the matchup sentence", () => {
    const p = parseVoiceBet("We're playing FIFA 2v2. Rohan and Nihal are a team, we're calling them Team RN. Roshan and Hitesh are the other team, Team RH.", ME);
    expect(p.sides).toEqual([RN, RH]);
    expect(p.behavior).toBe("create");
    expect(p.teams).toBeNull();
  });
  it("we're calling ourselves the Goats", () => {
    const p = parseVoiceBet("Me and Nihal vs Roshan and Hitesh in FIFA, we're calling ourselves the Goats. We're Argentina, they're Colombia.", ME);
    expect(p.sides).toEqual([{ label: "The Goats", members: ["Rohan", "Nihal"] }, PAIRS[1]]);
    expect(p.teams).toEqual([{ side: "The Goats", label: "Argentina" }, { side: "Roshan + Hitesh", label: "Colombia" }]);
    expect(p.chance).toBeGreaterThan(0.5);
  });
  it("a club said of one member is the whole team's", () => {
    const p = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Roshan is Colombia and Rohan is Argentina.", ME);
    expect(p.sides).toEqual(PAIRS);
    expect(p.teams).toEqual(expect.arrayContaining([{ side: "Roshan + Hitesh", label: "Colombia" }, { side: "Rohan + Nihal", label: "Argentina" }]));
  });
  it("teams with no roster are still read the old way", () => {
    expect(parseVoiceBet("team akhil vs team tj", CREW).sides).toEqual([{ label: "Team Akhil", members: ["Akhil"] }, { label: "Team TJ", members: ["TJ"] }]);
    expect(parseVoiceBet("team rocket vs team magma", CREW).sides.map((s) => s.label)).toEqual(["Team Rocket", "Team Magma"]);
    expect(parseVoiceBet("me and rishi vs the girls", CREW).sides).toEqual([{ label: "Akhil + Rishi", members: ["Akhil", "Rishi"] }, { label: "The girls" }]);
  });
});

describe("bigger teams", () => {
  it("3v3 from a comma list", () => {
    const p = parseVoiceBet("Akhil, AJ and TJ vs Rishi, Rohan and Nihal in basketball to 21", CREW);
    expect(p.sides).toEqual([
      { label: "Akhil + AJ + TJ", members: ["Akhil", "AJ", "TJ"] },
      { label: "Rishi + Rohan + Nihal", members: ["Rishi", "Rohan", "Nihal"] },
    ]);
    expect(p.game).toBe("game to 21");
    expect(p.lines[0].market_type).toBe("first_to");
  });
  it("3v3 from speech with no commas and no capitals", () => {
    const p = parseVoiceBet("akhil aj and tj versus rishi rohan and nihal basketball to 21", CREW);
    expect(p.sides.map((s) => s.members)).toEqual([["Akhil", "AJ", "TJ"], ["Rishi", "Rohan", "Nihal"]]);
  });
  it("3 on 3 with the user on a side", () => {
    const p = parseVoiceBet("3 on 3 hoops, me Sam and Ben against Dev Max and Leo", CREW);
    expect(p.sides.map((s) => s.members)).toEqual([["Akhil", "Sam", "Ben"], ["Dev", "Max", "Leo"]]);
    expect(p.game).toBe("3v3");
  });
  it("5v5", () => {
    const p = parseVoiceBet("5v5 basketball. Akhil, AJ, TJ, Sam and Ben vs Rishi, Rohan, Nihal, Dev and Max", CREW);
    expect(p.sides.map((s) => s.members)).toEqual([["Akhil", "AJ", "TJ", "Sam", "Ben"], ["Rishi", "Rohan", "Nihal", "Dev", "Max"]]);
    expect(p.game).toBe("5v5");
    expect(p.lines[0].sides).toHaveLength(2);
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
  });
  it("10v10 is two sides of ten", () => {
    const a = ["Ann", "Bea", "Cal", "Dov", "Eli", "Fay", "Gus", "Hal", "Ivy", "Jed"];
    const b = ["Kai", "Lou", "Moe", "Ned", "Oli", "Pam", "Quin", "Ray", "Sid", "Tom"];
    const p = parseVoiceBet(`10v10 soccer, ${a.slice(0, 9).join(", ")} and ${a[9]} vs ${b.slice(0, 9).join(", ")} and ${b[9]}`, CREW);
    expect(p.sides.map((s) => s.members)).toEqual([a, b]);
    expect(p.game).toBe("10v10");
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
  });
  it("names the format", () => {
    expect(gameSize("3v3 hoops")).toBe("3v3");
    expect(gameSize("5 v 5 tonight")).toBe("5v5");
    expect(gameSize("four on four")).toBe("4v4");
    expect(gameSize("three versus three")).toBe("3v3");
    expect(gameSize("5 a side")).toBe("5v5");
    expect(gameSize("five-a-side soccer")).toBe("5v5");
    expect(gameSize("AJ beat TJ 8 to 2")).toBeNull();
    expect(gameSize("we split 5 and 5")).toBeNull();
    expect(parseVoiceBet("five a side soccer, shirts vs skins", CREW).game).toBe("5v5");
  });
  it("a plain one on one is untouched", () => {
    const p = parseVoiceBet("Me vs TJ, game to 11", CREW);
    expect(p.sides).toEqual([{ label: "Akhil" }, { label: "TJ" }]);
    expect(p.chanceSource).toBe("even");
  });
});

describe("the instant estimate for teams", () => {
  it("per-person records are attributed to the right person and combined per team", () => {
    const strong = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Rohan has won 150 of 200. Nihal has won 70 of 100. Roshan has won 20 of 100 and Hitesh has won 10 of 60.", ME);
    expect(strong.sides).toEqual(PAIRS);
    expect(strong.record).toBeNull();
    expect(strong.chanceSource).toBe("ai");
    expect(strong.chanceOn).toBe("Rohan + Nihal");
    expect(strong.chance).toBeGreaterThan(0.7);
    expect(strong.reasoning).toContain("Records favor Rohan + Nihal");
    const flipped = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Roshan has won 150 of 200. Hitesh has won 70 of 100. Rohan has won 20 of 100 and Nihal has won 10 of 60.", ME);
    expect(flipped.chance).toBeCloseTo(1 - strong.chance!, 6);
  });
  it("experience alone moves it, and never having played counts", () => {
    const p = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh at ping pong. Rohan has played 500 times and Nihal has played 300 times. Roshan has played 10 times and Hitesh has never played.", ME);
    expect(p.chanceSource).toBe("ai");
    expect(p.chance).toBeGreaterThan(0.6);
    expect(p.reasoning).toContain("has played more");
  });
  it("the in-game team nudges the line by its rating, one team or one on one", () => {
    const team = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Rohan and Nihal are France, Roshan and Hitesh are Japan.", ME);
    expect(team.chance).toBeGreaterThan(0.55);
    expect(team.reasoning).toContain("France");
    const level = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Rohan and Nihal are France, Roshan and Hitesh are France.", ME);
    expect(level.chance).toBe(0.5);
  });
  it("a record for the team as a whole counts", () => {
    const p = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. We've played 20 games together and won 14.", ME);
    expect(p.chance).toBeGreaterThan(0.55);
    expect(p.reasoning).toContain("14 of 20");
  });
  it("stays inside 8 to 92 percent and is a no-op with nothing said", () => {
    const wild = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA. Rohan has won 999 of 1000. Nihal has won 990 of 1000. Roshan has won 1 of 1000. Hitesh has won 2 of 1000.", ME);
    expect(wild.chance).toBeLessThanOrEqual(0.92);
    const plain = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA", ME, );
    expect(applyContextEstimate("Rohan and Nihal vs Roshan and Hitesh in FIFA", plain, ME)).toBe(plain);
    expect(plain.chanceSource).toBe("even");
  });
  it("a head-to-head record between the teams still prices by Laplace", () => {
    const p = parseVoiceBet("Rohan and Nihal vs Roshan and Hitesh in FIFA, Rohan and Nihal won 7 of 10", ME);
    expect(p.chanceSource).toBe("laplace");
    expect(p.chance).toBeCloseTo(8 / 12, 6);
  });
});

describe("nothing here is FIFA-shaped", () => {
  it("what a team plays as, in any video game", () => {
    const p = parseVoiceBet("2v2 NBA 2K, me and Nihal vs Roshan and Hitesh, we're the Lakers and they're the Pistons", ME);
    expect(p.sides).toEqual(PAIRS);
    expect([p.activity, p.game]).toEqual(["nba 2k", "2v2"]);
    expect(p.teams).toEqual([{ side: "Rohan + Nihal", label: "Lakers" }, { side: "Roshan + Hitesh", label: "Pistons" }]);
    // The ratings table is soccer: it must not nudge a 2K line.
    expect(p.chanceSource).toBe("even");
    const madden = parseVoiceBet("Madden, AJ vs TJ, AJ is the Chiefs and TJ is the Panthers.", CREW);
    expect(madden.teams).toEqual([{ side: "AJ", label: "Chiefs" }, { side: "TJ", label: "Panthers" }]);
  });
  it("per-person records in a kart racer, a card game with partners and doubles pickleball", () => {
    const kart = parseVoiceBet("Mario Kart, me and Sam vs Dev and Leo, Dev has won 30 of 40 races and Leo has won 25 of 40, I have won 5 of 40 and Sam has won 2 of 30", ME);
    expect(kart.sides.map((s) => s.label)).toEqual(["Rohan + Sam", "Dev + Leo"]);
    expect([kart.chanceSource, kart.chanceOn]).toEqual(["ai", "Rohan + Sam"]);
    expect(kart.chance).toBeLessThan(0.3);
    const spades = parseVoiceBet("Spades, me and Maya against Rishi and Jordan. Maya has played 400 hands and Rishi has played 20 hands, Jordan has played 10 hands and I have played 300 hands", CREW);
    expect(spades.chance).toBeGreaterThan(0.6);
    const pickle = parseVoiceBet("doubles pickleball me and Maya vs Rishi and Jordan, Maya plays in a league", CREW);
    expect([pickle.activity, pickle.game]).toEqual(["pickleball", "2v2"]);
    expect(pickle.chance).toBeGreaterThan(0.5);
  });
  it("a race is priced from usual times, one runner or a relay team", () => {
    const fiveK = parseVoiceBet("me vs TJ in a 5k, I run about a 24 minute 5k and he runs 27:30", CREW);
    expect([fiveK.activity, fiveK.chanceOn]).toEqual(["running", "Akhil"]);
    expect(fiveK.chance).toBeGreaterThan(0.8);
    expect(fiveK.reasoning).toContain("Akhil 24:00, TJ 27:30");
    const mile = parseVoiceBet("Sam vs Ben mile race, Sam runs a 7 minute mile and Ben is at 8:15 pace", CREW);
    expect(mile.chanceOn).toBe("Sam");
    expect(mile.chance).toBeGreaterThan(0.8);
    // A time said about something that is not a race moves nothing.
    expect(parseVoiceBet("Dev vs Leo, who eats more wings in 5 minutes", CREW).chanceSource).toBe("even");
    const relay = parseVoiceBet("4x100 relay at field day, team red is Sam, Ben, Max and Leo, team blue is Dev, Priya, Kai and Noah", CREW);
    expect(relay.sides).toEqual([{ label: "Team Red", members: ["Sam", "Ben", "Max", "Leo"] }, { label: "Team Blue", members: ["Dev", "Priya", "Kai", "Noah"] }]);
    expect([relay.activity, relay.game]).toEqual(["running", "4v4"]);
  });
  it("the name of a game, or a relative's title, is never a player", () => {
    const kemps = parseVoiceBet("We're playing Kemps, me and Sam against Dev and Leo, first team to spell out KEMPS loses.", ME);
    expect(kemps.sides).toEqual([{ label: "Rohan + Sam", members: ["Rohan", "Sam"] }, { label: "Dev + Leo", members: ["Dev", "Leo"] }]);
    const mile = parseVoiceBet("mile race me against my brother ben i run a 6 45 mile", ME);
    expect(mile.sides.map((s) => s.label)).toEqual(["Rohan", "Ben"]);
    const corn = parseVoiceBet("cornhole doubles to 21 me and uncle rick versus cousin jay and aunt deb", ME);
    expect(corn.sides.map((s) => s.members)).toEqual([["Rohan", "Rick"], ["Jay", "Deb"]]);
    // A made-up game is its own game, whatever its props are called.
    const made = parseVoiceBet("We made up a game called Trashketball. Me and Nihal vs Roshan and Hitesh. You throw a tennis ball into a trash can, 10 throws each. In practice I made 4 of 10 and Roshan made 7 of 10.", ME);
    expect(made.activity).toBe("custom");
    expect(made.chanceOn).toBe("Rohan + Nihal");
    expect(made.chance).toBeLessThan(0.5);
  });
  it("pickup basketball of any size reads its target", () => {
    const three = parseVoiceBet("3 on 3 pickup to 21 by ones and twos, me Sam and Ben against Dev Max and Leo", ME);
    expect([three.activity, three.game]).toEqual(["pickup basketball", "game to 21"]);
    expect(three.sides.map((s) => s.members?.length)).toEqual([3, 3]);
    const five = parseVoiceBet("its five on five full court me akhil aj tj and sam against rishi nihal dev max and leo", ME);
    expect(five.activity).toBe("pickup basketball");
    expect(five.sides.map((s) => s.members?.length)).toEqual([5, 5]);
  });
});

