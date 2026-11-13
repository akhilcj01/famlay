# Bet catalog — templates for “bet on anything”

Research date: Friday, November 13, 2026 (America/New_York).  
Purpose: give Callit Product a concrete template library for the natural-language create flow (North Star #1–3). Each template lists suggested market types and the **inputs the AI (or the math fallback) needs**. Missing required inputs should be asked as one tight follow-up, not a long form.

Line-type vocabulary used below:

- **Moneyline (ML):** who wins. Two-way, or multi-way including a draw / field.
- **Over/Under (O/U):** a total crosses a 0.5-offset line (15.5 threes, 3.5 goals, 8.5 minutes).
- **Spread / handicap:** a margin of victory (AJ −3.5 points, City −1).
- **Prop:** a side market on one participant or event detail (first scorer, most fries, clean sheet).
- **First-to:** first participant to hit N (first to 5 makes, first to finish the bowl).
- **Yes/No:** a binary event (does the chores get done by 8pm?).
- **Place / podium:** finishing 1st / top-2 in a field of 3+.

Stakes are orthogonal to the market: tracked money / IOU, meals, cents, or bragging. Settlement rule is required on every template.

---

## How the AI should use this catalog

1. Classify the user’s sentence into one or more templates (a night can have a primary ML plus an O/U and a prop).
2. Extract listed inputs; if a **required** field is missing, ask at most one combined clarification.
3. Prefer markets the user implied; always offer one extra standard market (usually O/U or a prop) they can delete.
4. If the event is a real listed sport, optionally enrich with The Odds API (see `reference-odds.md`). Otherwise math fallback only.
5. Always emit: participants, markets + odds, a one-line why, and a settlement rule (who decides, evidence, deadline).

---

## 1. Sports (real-world, watchable)

**Examples:** “Lakers–Celtics tonight,” “EPL, City vs Arsenal, O/U 2.5,” “will the Commanders cover.”

| Market | When to propose |
|---|---|
| ML (2-way or 3-way with draw for soccer) | Always |
| Spread | US-style sports, or when user states a margin |
| O/U team total or game total | When a number is in the prompt, else one default total |
| Player props | When a player is named (points, goals, threes, outs) |
| First-to / first scorer | Soccer, hockey, “first team to 20” |
| Yes/No futures | “Will this team make the playoffs” (needs a settle date + source) |

**AI inputs**

- Required: sport/league, two (or more) sides, start time or “when it starts.”
- Optional: named players, a posted line the user already has, home/away, period (full game / 1H).
- Reference: Odds API `h2h` (+ `spreads,totals` if needed); vig-free blend.
- Settlement: official box score / league site; creator confirms if the source is ambiguous.

---

## 2. Video games — FC 26 / FC 27 (or similar) club vs club

**Examples:** “FC 26, Barça vs Madrid, I’m better than TJ,” “O/U 3.5 goals, first scorer.”

| Market | When to propose |
|---|---|
| ML + draw | Always for 11-v-11 soccer games |
| O/U total goals (2.5 / 3.5 / 4.5) | Always; pick the line nearest 50% |
| Team total goals | If one side is clearly stronger |
| Props: anytime / first scorer, clean sheet, both teams to score | If the user names attackers or wants spice |
| Spread (−1, −1.5) | Skill-gap games |

**AI inputs**

- Required: game title + mode (kick-off, clubs, ultimate team), the two clubs or overall ratings, who is playing which club, number of games in the set (1, best of 3).
- Optional: user skill gap (“Akhil won 7 of last 10”), half-length, difficulty, “no MVC / no lag claim” house rules.
- Reference: **do not scrape EA/SoFIFA/FUTBIN** (`reference-odds.md`). Use skill slider + optional user-typed overalls; Poisson math for totals.
- Settlement: final score screenshot; creator or both confirm. State whether disconnects void or count as a loss.

---

## 3. Other video games (FPS, Madden, fighting, Mario Kart, etc.)

**Examples:** “Warzone kills O/U 8.5,” “best-of-3 Tekken, I’m +150,” “Kart, 4 of us, first to 3 cup wins.”

| Market | When to propose |
|---|---|
| ML / multi-way winner | Always |
| O/U (kills, score, cup points, time) | When a countable stat exists |
| First-to-N rounds or wins | Best-of series, racing |
| Props (first blood, most deaths, no items) | If the game supports it |
| Spread in score or remaining health | Fighting games, Madden |

**AI inputs**

- Required: title, mode, participants, series length, platform (for settle evidence).
- Optional: ranked/casual, character picks, handicap, remake rules.
- Settlement: end-screen screenshot or lobby result. Void rules for quits.

---

## 4. Pickup hoops / rec sports

**Examples (from the North Star):** “AJ 8/20 threes vs Rishi 12/20, O/U 15.5 makes out of 30.” Also runs, 21, 3v3, pickup soccer, rec softball.

| Market | When to propose |
|---|---|
| ML (game winner, or who hits more makes) | Always |
| O/U combined makes / points / runs | Flagship for shooting contests and games to N |
| Player props (makes, fouls, first to 11) | When a player line is stated |
| Spread | Mismatched 5v5 or 1v1 |
| First-to | Games to 11 / 15 / 21 |

**AI inputs**

- Required: format (1v1, 3v3, shooting contest), participants or teams, target score or number of attempts, court/location (for the card, not for geofencing).
- Optional: historical make-rates (“AJ is 8/20”), make window (threes only), winners-out, foul rules, weather.
- Math: binomial for shooting; simple skill Elo for 1v1.
- Settlement: live count agreed at the court; one designated scorekeeper; phone video if disputed.

---

## 5. Board games and tabletop

**Examples:** “Catan game night, 4 players,” “tonight’s poker, most chips after 90 minutes,” “commander, first to eliminate me.”

| Market | When to propose |
|---|---|
| Multi-way ML (winner) | Always |
| Place / top-2 | 4+ players |
| O/U game length (minutes or turns) | Almost always fun |
| Props: first to X VP, longest road, who is eliminated first | Game-specific |
| Head-to-head side bet inside the table | “Akhil finishes ahead of TJ” |

**AI inputs**

- Required: game, player list, house rules that change winning (cities-and-knights, house banker).
- Optional: typical play time, seating, expansions, “winner is highest score at time-cap.”
- Math: uniform prior unless a skill gap or H2H is given; do not invent “Catan ratings.”
- Settlement: photo of the board / score pad; time-cap rule must be written before start.

---

## 6. Eating speed and food challenges

**Examples:** “AJ vs Rishi, who finishes the burrito faster,” “O/U 6.5 minutes on the burger,” “first to 10 wings.”

| Market | When to propose |
|---|---|
| ML (who finishes first) | Always for 2+ eaters |
| O/U finish time | Always; ask for a guessed time if missing |
| First-to-N units (wings, slices, tacos) | When the food is countable |
| Props: no-drink, leftover ounces, spicy DNF | If mentioned |

**AI inputs**

- Required: food and portion (same plate for both), participants, start signal.
- Optional: drinks allowed, forfeit if leftover, photo of the plates, prior times.
- Math: if prior times exist, use them as a log-normal / just a smoothed average for the O/U; else a wide prior and a mid line.
- Settlement: third-person timer + empty-plate photo. DNF = loss or void (say which).

---

## 7. Chores and household labor

**Examples:** “dishes done by 8pm,” “who takes the trash more times this week, O/U 4.5 for Akhil,” “laundry folded before kickoff.”

| Market | When to propose |
|---|---|
| Yes/No (done by deadline) | Default for a single task |
| ML (who does it, or who does more) | Two roommates |
| O/U count over a period | Recurring chores |
| First-to (first to finish their list) | Weekend cleanups) |

**AI inputs**

- Required: task definition (what “done” means), who is on the hook, deadline or window.
- Optional: apartment/group, evidence (photo of sink), recurring schedule.
- Settlement: photo or assignee + one roommate confirm. Be explicit: “done” means in the dishwasher vs put away.

---

## 8. Fitness and training

**Examples:** “O/U 45.5 push-ups,” “who runs the loop faster,” “gym 4 days this week, yes/no,” “plank O/U 2:30.”

| Market | When to propose |
|---|---|
| ML (who wins the workout) | Head-to-head |
| O/U reps, time, distance, weight | Always when a number is natural |
| First-to a milestone (first to 1000 weekly steps over X, first to a 5K PR) | Challenges |
| Yes/No compliance (made 4 sessions) | Habit bets |

**AI inputs**

- Required: movement, participants, exact standard (ROM, route, treadmill vs outdoors).
- Optional: handicap (weight, time), tracking source (Strava, screenshot), injury void.
- Math: use last known result if given; otherwise user-guessed line, wide variance.
- Settlement: video or app screenshot; define what invalidates (paused watch, short ROM).

---

## 9. Trivia and pub quizzes

**Examples:** “our team O/U 42.5 points,” “I get more correct than TJ,” “first to buzz 5.”

| Market | When to propose |
|---|---|
| ML (winning team / person) | Always |
| O/U team or personal score | Default side market |
| Props: perfect picture round, first place | If the format has rounds |
| First-to-N correct | Head-to-head buzzers |

**AI inputs**

- Required: format (pub quiz, online, homemade), participants or teams, number of questions / scoring rules.
- Optional: topics, handicaps, whether phones are banned.
- Settlement: official score sheet or quizmaster; house quiz needs a pre-agreed answer key.

---

## 10. Life events, plans, and culture

**Examples:** “will she text back tonight,” “Akhil is late to dinner O/U 15.5 minutes,” “this movie does $100M opening,” “it rains on Saturday.”

| Market | When to propose |
|---|---|
| Yes/No | Default for life events |
| ML (which plan happens, which movie wins the weekend) | Competing outcomes |
| O/U (minutes late, dollar amount, temperature) | When a quantity exists |
| First-to (first friend engaged, first to get the promotion) | Long-dated, needs a close date |

**AI inputs**

- Required: a precise, observable claim, a resolution source, a close time.
- Optional: timezone, “void if plans cancel,” public data source (weather service, Box Office Mojo / official studio, etc.).
- Guardrails: refuse or hard-block markets that target minors, sexual/private medical facts about a non-consenting person, harassment, or illegal acts. Life-event bets should be among consenting friends.
- Settlement: pre-stated source. If the source is “we’ll know,” require group vote.

---

## 11. Creator / dare / “anything else”

**Examples:** “I can beat the dark souls boss before midnight,” “no-phone Sunday,” “the group sings or pays.”

| Market | When to propose |
|---|---|
| Yes/No | Default |
| O/U attempts or time | When it is a run |
| First-to among a group | Group dares |

**AI inputs**

- Required: the claim in one sentence, success criteria, deadline, evidence.
- Settlement: video, or all participants vote. If criteria are vague, the AI must tighten them before odds are offered.

---

## Suggested default chips on the create screen

Keep these as quick-start chips (North Star / eng pass already calls for templates as chips). Copy can be typographic, not emoji-led:

1. Pickup hoops / shooting
2. FC / video game
3. Watch the game (real sports)
4. Board game night
5. Who eats faster
6. Chores / roommates
7. Fitness
8. Trivia
9. Life / “will it happen”
10. Blank — just type it

Each chip should prefill a one-line example from this file (the burrito, the 15.5 threes, the Catan table) and then hand the user to the single text box.

---

## Odds and AI output checklist (every template)

The model (or fallback) should return JSON-shaped:

- `title` (share-card headline)
- `category` (one of the sections above)
- `participants[]` / `sides[]`
- `markets[]` with `{type, line, outcomes[], american, decimal, implied_p, why}`
- `settlement` `{mode: creator|group_vote, rule, evidence, deadline}`
- `stake_suggestions` (bragging, meal, cents, tracked IOU) — never a payment request
- `confidence` (low if priors were invented)
- `needs` (list of missing inputs, if any)

If confidence is low, still produce a line, mark it “gut-feel prior,” and let users edit or add their own odds (North Star #3).
