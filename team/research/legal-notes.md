# Legal and compliance notes — Callit (US)

**This is not legal advice.** It is a research briefing for the founder and Callit Product, compiled Friday, November 13, 2026 (America/New_York), from public sources cited below. US gambling, sweepstakes, payments, and app-store rules are state-specific and changing quickly (especially around prediction markets and “sweepstakes” sportsbooks). Before launch copy, age gates, IOU language, or any path to real money, get counsel licensed in the relevant states.

North Star constraint already in force: *Later: possibly real-money betting (legal scope TBD; do not build payments now).* That is the correct default.

---

## A. No-real-money social betting (the current product)

### A.1 The legal idea, and the risk

US state gambling statutes typically look for some mix of **consideration**, **chance**, and a **prize of value**. A social app that is truly closed-loop — no cash in, no cash or redeemable prize out, no sale of chips that convert to value — is the model the American Gaming Association contrasts with illegal “sweepstakes casinos.” AGA describes social casino games as a “closed loop economy where rewards cannot be redeemed for real world currency, used to win prizes, or traded to other players.” Sweepstakes casinos, by contrast, use a dual-currency system so some credits can be exchanged for cash or prizes.

Source: [AGA, “Regulatory Vigilance Critical to Ensure ‘Sweepstakes’ Don’t Threaten Consumers…” (Feb 2025 memo)](https://www.americangaming.org/wp-content/uploads/2025/02/Sweepstakes-Memo-Final.pdf).

Callit’s safer v1 posture:

- No deposits, withdrawals, wallets, or in-app purchase of “betting credits.”
- Virtual points / bragging rights / badges are non-redeemable and non-transferable for value.
- Copy should not say “cash out,” “withdraw,” or “real winnings.”
- Do not build a second “sweeps” currency that converts to prizes. That is the model state regulators have been targeting (see §A.4).

Even then, **an app that organizes wagers and tracks debts can still look like a betting operator** if it is the place people agree to stake money or meals of value. That is the IOU issue in §A.3. This is the highest-risk product decision in the North Star and needs counsel, not just store-guideline hygiene.

### A.2 App Store (Apple) — Guideline 5.3 and age ratings

Official: [App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) (page last updated October 16, 2026).

**5.3 Gaming, Gambling, and Lotteries** (quoted in substance from the official guideline text):

- **5.3.1** Sweepstakes and contests must be sponsored by the developer of the app.
- **5.3.2** Official rules for sweepstakes, contests, and raffles must be presented in the app and must make clear that Apple is not a sponsor or involved.
- **5.3.3** Apps may not use in-app purchase to purchase credit or currency for use in conjunction with **real money gaming** of any kind.
- **5.3.4** Apps that offer **real money gaming** (examples given: sports betting, poker, casino games, horse racing) or lotteries must have necessary licensing and permissions in the locations where the app is used, must be **geo-restricted** to those locations, and must be **free** on the App Store. Illegal gambling aids are not permitted. Lottery apps must have consideration, chance, and a prize.

Separate legal-entity rule: apps in highly regulated fields, **including gambling**, “should be submitted by a legal entity that provides the services, and not by an individual developer” (Guideline 3.1.1 / 5.x legal section — see “highly regulated fields” on the same guidelines page).

**Age ratings (official App Store Connect definitions):** Apple distinguishes **Gambling** (“Betting or wagering using real money or in-game currency that may be exchanged for real money”) from **Simulated Gambling** (“Betting or wagering without using real money or in-game currency that can be exchanged for real money”) and from **Contests**. Sources: [Age ratings values and definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/).

On Apple’s current global scale in that document:

- **Infrequent simulated gambling** can appear at **13+** (and at **12+** on the older 4+/9+/12+/17+ table for “infrequent or mild simulated gambling”).
- **Frequent simulated gambling** and **Gambling** sit at the top band (**18+** on the newer scale; **17+** on the older “frequent or intense simulated gambling” table).

Answer the questionnaire honestly. A friends-betting app whose core loop is placing wagers (even for fun) is likely closer to frequent simulated gambling than to a mild side feature. Budget for a high age rating. Korea, Brazil, and France have extra regional rules for simulated gambling / 17+ apps, documented on the same Apple page.

If Callit later adds real-money gaming, 5.3.3–5.3.4 apply in full: licenses, geo-restriction, free download, no IAP for betting currency.

### A.3 Google Play

Official: [Real-Money Gambling, Games, and Contests](https://support.google.com/googleplay/android-developer/answer/9877032).

Play generally prohibits apps that enable wagering **real money (including in-app items bought with money) to obtain a prize of real-world monetary value**, except for licensed, Google-approved gambling apps and a defined DFS path. Approved real-money gambling / DFS apps must be **free to download**, must **not** use Google Play Billing, must block minors and unlicensed locations, must be rated **AO / IARC equivalent**, and must display responsible-gambling information. The developer has to complete Google’s application process and hold valid licenses.

**Simulated gambling** is allowed as a content category, but Play **prohibits simulated-gambling / social-casino apps from promoting or directing users to real-money gambling**, including via ads and “bet / register / compete for cash” calls to action (same policy page, ads section). Do not deep-link Callit users to DraftKings, Kalshi cash trading, etc.

Fill the IARC questionnaire in Play Console accurately. Content-rating process: [Content rating requirements](https://support.google.com/googleplay/android-developer/answer/9859655).

### A.4 Tracked-IOU stakes (money, meals, cents)

North Star item 5 allows stakes of “money (tracked), meals, cents, or just for fun.” Tracking is not the same as processing payments, but it is not legally empty:

- If users stake **something of value** (cash they will Venmo later, a purchased dinner) and the app is the forum that accepts, records, and enforces that stake, many state statutes and the AGA’s Michigan example treat “wager[ing] something of monetary value for the opportunity to win something of monetary value” as gambling, including when the operator is unlicensed. See the Michigan Gaming Control Board theories excerpted in the [AGA sweepstakes memo](https://www.americangaming.org/wp-content/uploads/2025/02/Sweepstakes-Memo-Final.pdf) (Lawful Sports Betting Act; Michigan Penal Code language on paying based on an uncertain event).
- Meals and “cents” can still be value. “Bragging rights only” is the cleanest product mode.
- If IOU tracking ships at all:
  - Frame it as **optional private record-keeping among friends**, not as collection, escrow, or a guarantee of payment.
  - Never move the money. No payment APIs, no “Pay with Venmo” that is tied to a bet outcome (a deep link that is just “open Venmo” is still worth counsel review).
  - Default new bets to **bragging rights**. Make “track $” an explicit, adult opt-in with a disclaimer that Callit does not settle debts and that unlicensed real-money wagering may be illegal where they live.
  - Do not display dollar amounts on public or share cards (also a Venmo-style privacy issue; see `inspiration.md`).
  - Give users a way to mark settled / write off / delete a debt.

This is the feature most likely to get a store rejection *or* a state-law problem even when Apple/Google would accept a pure simulated game. **Get counsel before shipping tracked cash IOUs.**

### A.5 Sweepstakes model — do not “just add prizes”

The 2025–2026 US trend is **hostility**, not a loophole. AGA describes sweepstakes casinos and “sweepstakes sportsbooks” as dual-currency products that functionally pay cash while claiming they are not gambling. Michigan already sent cease-and-desist letters (Stake.us, VGW) and asserted unlicensed internet gaming / sports betting and illegal gambling. AGA urges AGs and legislatures to close the gap. Source: [AGA memo](https://www.americangaming.org/wp-content/uploads/2025/02/Sweepstakes-Memo-Final.pdf). Industry coverage through 2026 continues to flag state crackdowns and an uncertain outlook into 2027 (e.g. [Legal Sports Report](https://www.legalsportsreport.com/286826/sweepstakes-casinos-face-uncertain-future-heading-into-2027/)).

If Callit ever runs a prize drawing:

- Apple 5.3.1–5.3.2: developer-sponsored, official rules in-app, Apple not a sponsor.
- Play’s gamified-loyalty / sweepstakes-style rules (official rules, fixed winners/deadlines where applicable, no using game performance to exponentiate a purchased loyalty currency in *game* apps) are on the [same Play gambling policy](https://support.google.com/googleplay/android-developer/answer/9877032).
- “No purchase necessary,” official rules, void-where-prohibited, and state registration (New York, Florida, and others have filing thresholds) are typical US sweepstakes hygiene — again, counsel, not a weekend markdown file.
- A competing iOS app, **Callit – Event Predictions**, already markets a sports-prediction **sweepstakes** model (see `name-check.md`). Do not copy that structure.

**Recommendation:** ship no prizes and no dual currency in v1.

### A.6 Age gating (even with no real money)

- **COPPA / under-13:** if the app is not directed at children, still block under-13s. Apple now documents social-media and UGC descriptors and a “social media disabled for users under 13” control in [age-rating definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/).
- **Store rating:** expect Teen / 13+ at a minimum; frequent simulated gambling can force **17+ / 18+**. Set the rating honestly; don’t chase 4+.
- **Product gate:** date-of-birth at signup, session re-check, no “skip.” A typed birthday is weak; it is still the v1 minimum. Do not market to kids (the existing Google Play “Call It” football app’s reviews mention kids playing — that is a pattern to avoid in Callit copy).
- If IOUs or any prize of value exist, treat **18+** as a floor and consider **21+** in line with most US online sports-betting ages (see §B). When real money exists, self-declared age is not enough (KYC).

Also ship: a clear in-app and store-listing disclaimer that Callit is **not real-money gambling**, is **for entertainment / optional IOU tracking only**, plus stub Terms and Privacy (already in the engineering pass). Responsible-play links (e.g. NCPG, 1-800-GAMBLER) are inexpensive trust and may be required later.

---

## B. What real money would require (later; do not build payments now)

### B.1 State-licensed sportsbook / peer-to-peer betting

In 2018 the US Supreme Court struck down PASPA in *Murphy v. NCAA*, returning sports-betting authorization to the states. The American Gaming Association’s contemporary statement is at [aga-statement-on-supreme-court-ruling-on-murphy-v-ncaa](https://www.americangaming.org/aga-statement-on-supreme-court-ruling-on-murphy-v-ncaa/).

As of a January 29, 2026 NCSL letter, **39 states** had chosen to legalize sports betting, with state-level licensing, AML/KYC, consumer-protection tools, and audits. Source: [NCSL letter on prediction markets / sports betting](https://www.ncsl.org/resources/details/ncsl-urges-congress-to-address-unregulated-sports-betting-via-prediction-markets).

Practical implications for a real-money Callit:

- **License in each state (and tribal compact geography) where users may place a bet.** There is no single federal “social sportsbook” license. Some states still prohibit online or all sports betting.
- **P2P / exchange wagering is not automatically legal** where a sportsbook is legal. Some states only authorize operator-vs-customer books; exchange/P2P often needs a specific approval (for example, North Carolina’s sports-wagering rules discuss exchange wagering subject to director approval — see the [NC Lottery Commission sports-wagering rules manual](https://ncgaming.gov/wp-content/uploads/2025/07/North_Carolina_State_Lottery_Commission_Rules_Manual_for_Sports_Wagering_and_Pari-Mutuel_Wagering_December_18_2024.pdf) and related administrative code). Assume “friends bet each other and we hold the stake” is **in-scope gambling activity**, not a carve-out, unless counsel finds a statute that says otherwise.
- **KYC / AML:** identity and age verification, sanctions screening, and typically 18+ or **21+** by state. Secondary 2026 summaries (e.g. state-by-state KYC roundups) report most online markets are 21+, with a minority at 18 — verify per state, do not guess in product copy.
- **Geofencing:** the user must be physically in a licensed jurisdiction at the time of the wager. IP is not enough; licensed operators use location tech and block VPNs. Cross-state transmission can also raise federal issues (Wire Act / UIGEA analyses are fact-specific; see 31 U.S.C. § 5362 definitions: [uscode.house.gov](https://uscode.house.gov/us/usc/119-138/t31/s5362/)).
- **App stores:** Apple 5.3.4 and Google’s licensed-gambling program (free app, no IAP, AO rating, geo + age blocks, responsible-gambling disclosures, Google pre-approval).
- **Corporate form, surety, testing labs, responsible-gaming tools, house-edge or exchange disclosures, tax withholding** — all standard in licensed markets. This is a multi-year, multi-million-dollar path, not a feature flag.

### B.2 The prediction-market / CFTC route (the “Kalshi path”)

Kalshi operates as a **CFTC-designated contract market (DCM)** offering event contracts, including sports, under the federal Commodity Exchange Act framework. That path is **not** “skip the states and list sports bets.” As of 2026 it is under intense litigation and rulemaking:

- DLA Piper’s September 2, 2026 alert summarizes the conflict: platforms and (in some actions) the CFTC argue federal preemption; states argue sports event contracts are unlicensed gaming and not “swaps.” **19 states** were in related proceedings. The **Third Circuit** had ruled in Kalshi’s favor; on **August 28, 2026** the **Ninth Circuit** ruled 3–0 against Kalshi (*KalshiEX, LLC v. Assad*), holding sports event contracts are not swaps and that federal law does **not** preempt state gambling regulation — a confirmed circuit split. A CFTC NPRM (June 10, 2026) on Rule 40.11 / “gaming” was pending after a July 27, 2026 comment period; 44 states submitted a joint letter disputing CFTC authority. Source: [DLA Piper, “Legal status at odds” (2 Sep 2026)](https://www.dlapiper.com/en/insights/publications/2026/09/legal-status-at-odds-tracking-developments-in-prediction-markets-and-sports-betting).
- NCSL, writing for state legislatures on January 29, 2026, asked Congress to stop “unregulated sports betting … under the guise of event contracts,” citing *Murphy* and the 39-state legalization system. Source: [NCSL letter](https://www.ncsl.org/resources/details/ncsl-urges-congress-to-address-unregulated-sports-betting-via-prediction-markets).

**Implication for Callit:** becoming a DCM (or listing contracts on one) is a federal regulatory build — clearing, surveillance, membership, capital — and still may require state gaming licenses after the Ninth Circuit split. It is not a shortcut for a friends ledger. Do not market Callit as a “prediction market” in the Kalshi sense unless that is an actual, licensed plan.

### B.3 What not to do in the codebase now

- No payments, no custody, no “wallet balance,” no cash redemption.
- No sweepstakes dual currency.
- No “available in all 50 states” claim for anything that looks like wagering for value.
- Keep the disclaimer and the architecture so a future licensed mode could be geo-fenced and age-gated — but do not stub fake “real money” UI that reviewers could treat as intent.

---

## C. Practical v1 checklist (still not legal advice)

1. Counsel review of IOU-tracking and meal stakes before those ship; default to bragging rights.
2. Honest Apple/Google questionnaires; expect a mature simulated-gambling rating.
3. 13+ hard block at minimum; 18+ if IOUs exist; 21+ if real money ever exists.
4. Disclaimer + Terms + Privacy + “Apple/Google are not sponsors.”
5. No ads or links out to real-money books.
6. No prize pot, no sweeps currency.
7. Settlement is social (creator / group vote), not an official book payout.
8. Revisit this file when (not if) CFTC or state prediction-market law moves again.

If it is not on this list, it is not approved by this document. Ask a lawyer.

---

## D. Required in-app copy (ready to paste)

**This is not legal advice.** Counsel should review and approve this copy before it ships. It reflects the Product decisions log (bragging rights default; money/meal IOUs labeled “IOU, not real money”; no payments, sweepstakes, or sportsbook links) and the store-guideline research in sections A–C. Sources for the underlying rules: [Apple Guideline 5.3](https://developer.apple.com/app-store/review/guidelines/), [Apple age-rating definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/), [Google Play real-money gambling policy](https://support.google.com/googleplay/android-developer/answer/9877032). Age floor in this copy is **18+** because IOU tracking is in the North Star; if IOUs are removed and only bragging rights remain, counsel may still want 18+ given simulated-gambling ratings.

Do not add “cash out,” “withdraw,” “real winnings,” sportsbook deep links, or prize-draw language to any of these strings.

### D.1 Footer line

Use on every screen (or in a persistent legal footer / settings + create/settle sheets):

> Callit is a social app for friends. It is not a sportsbook and does not accept, hold, or transfer money. Stakes are bragging rights or optional IOUs you settle yourselves. No real-money gambling. 18+.

### D.2 Onboarding acknowledgement

Show as a required, unchecked checkbox on signup, in a readable type size, next to the date-of-birth field. The user cannot continue until it is checked. Do not pre-check it.

> I confirm that I am 18 or older. I understand that Callit is for entertainment among friends, is not real-money gambling, and does not pay out winnings or process payments. If I choose to track money or meal stakes, those are IOUs I settle outside the app, and I am responsible for following the laws where I live.

Optional second checkbox (privacy / terms — standard, still have counsel draft the actual Terms/Privacy):

> I agree to the Terms of Use and Privacy Policy.

### D.3 IOU stake helper text

Show when a user switches a stake from “Bragging rights” to money, cents, or a meal. Keep “Bragging rights” the default selection.

> This only tracks an IOU. It is not real-money gambling. Callit does not collect, hold, send, or guarantee payment. You and your friends settle up outside the app. Bragging rights is the default. Unlicensed real-money wagering may be illegal where you live.

On the rivalry ledger “mark as paid / settled up” control:

> Marks this IOU as settled between you. Callit does not move money.

Share cards and public/friend feeds must not show dollar amounts unless every participant has opted in (see the Venmo-style privacy note in `inspiration.md`).

### D.4 Age gate line

Blocked / under-age screen (after date-of-birth fails the 18+ check):

> You must be 18 or older to use Callit.

Input label on the gate / signup date-of-birth field:

> Enter your date of birth. You must be 18 or older.

Do not offer a “skip” or “I’m 18” toggle without a date. Re-check age on session start from the stored date of birth.

### D.5 App Store / Play review notes

Paste into App Store Connect “Review Notes” (and the Play equivalent) and keep consistent with the store listing. This is reviewer-facing, not user-facing.

> Callit is a social, friends-only prediction app. It is not real-money gaming: there are no deposits, withdrawals, wallets, redeemable credits, cash prizes, or sweepstakes, and no links or ads to sportsbooks or other real-money operators (Apple Guideline 5.3; Google Play Real-Money Gambling, Games, and Contests).
>
> Stakes default to bragging rights. Users may optionally record an IOU (money, cents, or a meal) as a private ledger among participants. The app never processes payments or collects a stake. IOU amounts are hidden from people who are not on the bet.
>
> We gate the app at 18+ with a date-of-birth check at signup (no skip). We will complete the age-rating questionnaire honestly, including Simulated Gambling and Contests descriptors.
>
> Apple is not a sponsor of any contest or activity in the app. We are not shipping sweepstakes, raffles, or redeemable prizes in this version. If that ever changes, official rules will appear in the app and will state that Apple is not a sponsor (Guideline 5.3.1–5.3.2).
>
> Please see the in-app footer, onboarding acknowledgement, and Terms for the same disclosure. Contact: [FOUNDER CONTACT].

Also in the store listing subtitle or description, include a short equivalent of D.1 so reviewers and users see it before download. Submit under a **legal entity** if App Review treats the app as a highly regulated category (see Guideline language in §A.2) — confirm with counsel.

The `error.tsx` / settings legal page should repeat D.1 and link Terms, Privacy, and a responsible-play resource (for example NCPG / 1-800-GAMBLER) without implying that Callit is a licensed sportsbook.
