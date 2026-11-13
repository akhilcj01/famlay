# Name check — “Callit” and alternatives

Research date: Friday, November 13, 2026 (America/New_York).  
Methods: RDAP lookups (`https://rdap.org/domain/…`) from this box; App Store / Google Play pages as cited; web trademark indexes pointing at USPTO serial numbers. Official USPTO TSDR/TESS pages were not reliably readable in this pass (TSDR UI returned an empty table; the TSDR API required auth), so trademark hits below are **secondary** and must be re-checked on [USPTO Trademark Search](https://tmsearch.uspto.gov/) / [TSDR](https://tsdr.uspto.gov/) by counsel. Domain RDAP is a **registration signal**, not a guarantee of availability or a green light to use the mark.

PLAN.md already treats Callit as a working name (“building as Callit so it’s a one-line rename later”) and lists alternatives: **Dibs, Clutch, Lockd, Sidebet**. Those four are checked below, plus Callit itself.

---

## 1. Callit

### 1.1 Domains (RDAP)

Timestamps below are converted from RDAP’s UTC values to America/New_York.

| Domain | RDAP result | Registered (ET) | Registry expiry (ET) | Status flags (as returned) |
|---|---|---|---|---|
| **callit.com** | **Registered** | Jul 29, 1996, 12:00 AM EDT | Jul 28, 2027, 12:00 AM EDT | client transfer prohibited |
| **callit.app** | **Registered** | Oct 6, 2021, 12:26 PM EDT | Oct 6, 2027, 12:26 PM EDT | active, auto renew period |
| **getcallit.com** | **Registered** | Feb 18, 2026, 10:20 PM EST | Feb 18, 2027, 10:20 PM EST | client delete/renew/transfer/update prohibited |
| **trycallit.com** | **Registered** | Apr 28, 2026, 11:36 PM EDT | Apr 28, 2027, 11:36 PM EDT | client delete/renew/transfer/update prohibited |
| **callit.bet** | **Registered** | Mar 24, 2026, 10:10 PM EDT | Mar 25, 2027, 10:10 PM EDT | client delete/renew/transfer/update prohibited |
| **callit.fun** | **Registered** | Apr 28, 2026, 10:41 AM EDT | Apr 28, 2027, 10:41 AM EDT | client delete/renew/transfer/update prohibited |
| **callit.dev** | **Registered** | May 13, 2026, 1:50 PM EDT | May 13, 2027, 1:50 PM EDT | client delete/transfer prohibited |
| **callit.club** | **Registered** | Jun 2, 2026, 12:55 PM EDT | Jun 2, 2027, 12:55 PM EDT | client delete/renew/transfer/update prohibited |
| **callit.net** | **Registered** | May 12, 2003, 2:49 PM EDT | May 12, 2027, 2:49 PM EDT | client delete/renew/transfer/update prohibited |
| **callitapp.com** | **Registered** | May 22, 2024, 9:55 AM EDT | May 22, 2028, 9:55 AM EDT | client transfer prohibited |
| **playcallit.com** | **Registered** | Feb 26, 2026, 12:34 PM EST | Feb 26, 2027, 12:34 PM EST | client delete/transfer prohibited |
| **playcallit.app** | **Registered** | Sep 30, 2026, 7:14 PM EDT | Sep 30, 2027, 7:14 PM EDT | client transfer prohibited |
| **thecallit.com** | **Registered** | Sep 20, 2023, 10:55 AM EDT | Sep 20, 2027, 10:55 AM EDT | locked flags |
| **justcallit.com** | **Registered** | Feb 9, 2013, 2:23 PM EST | Feb 9, 2027, 2:23 PM EST | client transfer prohibited |
| **call-it.com** | **Registered** | May 8, 2001, 6:51 AM EDT | May 8, 2028, 6:51 AM EDT | client transfer prohibited |
| **gocallit.com** | **Registered** | Oct 12, 2006, 1:02 PM EDT | Oct 12, 2027, 1:02 PM EDT | locked flags |
| **letscallit.com** | **Registered** | Dec 24, 2021, 2:08 PM EST | Dec 24, 2026, 2:08 PM EST | client transfer prohibited |
| **wecallit.com** | **Registered** | Feb 25, 2013, 2:27 PM EST | Feb 25, 2027, 2:27 PM EST | client transfer prohibited |
| **callitnow.com** | **Registered** | Jul 26, 2019, 3:48 AM EDT | Jul 26, 2027, 3:48 AM EDT | locked flags |
| **oncallit.com** | **Registered** | Feb 10, 2014, 2:15 PM EST | Feb 10, 2027, 2:15 PM EST | locked flags |
| **callitsocial.com** | **Registered** | Dec 10, 2011, 12:54 PM EST | Dec 10, 2026, 12:54 PM EST | locked flags |
| **callitt.com** | **Registered** | Dec 23, 2025, 9:00 AM EST | Dec 23, 2026, 9:00 AM EST | locked flags |

Several of the 2026 registrations (getcallit.com, trycallit.com, callit.bet, callit.fun, callit.dev, callit.club, playcallit.com, playcallit.app) look like recent defensive or speculative grabs in the same year Callit is being built. That is a yellow flag: the string is already being registered around this category.

**RDAP HTTP 404** on Nov 13, 2026 (no registration record returned — *possible* availability; confirm in a registrar cart, and note that some TLD RDAP services are incomplete):

- usecallit.com, joincallit.com, heycallit.com, itscallit.com
- callitfriends.com, friendscallit.com
- callitbet.com, betcallit.com
- makeacallit.com, appcallit.com
- getcallit.app, callitfriends.app

**Inconclusive (RDAP service missing / 404 on the TLD’s RDAP, not a reliable vacancy signal):** callit.io, callit.co, callit.gg, callit.me, callit.sports.

Box DNS was not used as evidence (this environment’s resolver maps public names to an internal `198.18.0.1` address).

### 1.2 App Store / Google Play collisions (high severity)

These are live or recently updated consumer apps, several in the **same job-to-be-done** as Callit.

1. **Called It: Predict Friends** (iOS) — **closest product collision.**  
   [https://apps.apple.com/us/app/called-it-predict-friends/id6762042980](https://apps.apple.com/us/app/called-it-predict-friends/id6762042980)  
   Developer: Even Kildal. Category: Social Networking. Age: 13+. Tagline on the store page: *“Social bets. Zero real money.”* The listing describes private friend groups, bets on anything (sports, crypto, polls, daily debates, “will she text back?”), virtual currency (Cred), group leaderboards, stakes/consequences (“What’s at stake / If you lose / You owe”), streaks, AI bet suggestions, shareable celebrations, and a “no real money / no KYC / no gambling” posture. First versions landed April 21–29, 2026 (version history on the store page). This is not a vague similarity; it is the same category pitch.

2. **Callit – Event Predictions** (iOS, third-party store index; official `apps.apple.com` URL was not confirmed in this pass).  
   [apppage.net listing, bundle/id 6763195318](https://apppage.net/preview/ios/6763195318)  
   Developer listed as **Curio Synergy Limited**. Sports, 17+, free. First released **July 26, 2026**, updated **October 8, 2026** (v1.0.5). The listing describes a **sports-prediction sweepstakes** app (“No purchase necessary… Void where prohibited”), daily challenges, streaks, dual virtual rewards (sweepstakes entries + practice credits) across football, basketball, baseball, hockey, and UFC. Same word mark, adjacent category, and a legal model Callit should not copy (see `legal-notes.md`).

3. **Call It** (Google Play).  
   [https://play.google.com/store/apps/details?id=com.callit.football](https://play.google.com/store/apps/details?id=com.callit.football)  
   Developer: InGameSports Inc. Live in-game NFL/NCAA/USFL *drive outcome* predictions, team leaderboards, private games, achievements. Updated March 11, 2025. 1K+ downloads, Everyone rating. Different mechanic (in-play football only) but identical spoken name.

4. **Call It: Live Sports & Trivia** (iOS).  
   [https://apps.apple.com/us/app/call-it-live-sports-trivia/id6800701790](https://apps.apple.com/us/app/call-it-live-sports-trivia/id6800701790)  
   Developer: Call It Sports Pty Ltd (Australia). 18+, Sports. Venue check-in, live “calls” during the match, streaks, prizes redeemed at the pub, trivia. Copyright © 2026. Official site referenced in the listing: callitsports.com.au.

5. Other near-string iOS apps: [Called it](https://apps.apple.com/us/app/called-it/id6738306288) (Warty Pig Limited, Sports, “Challenge your friends to predict anything… from sports to reality TV”), plus additional “Called It App” / “CalledIt Fans” listings that appeared in App Store search results.

**Store-search implication:** “Callit” / “Call It” / “Called It” is already a crowded query in Sports and Social. Discovery ads and exact-name search will not be clean. Apple and Google also have rules against apps that are confusingly similar to existing apps; that is a review risk, not just a marketing inconvenience.

### 1.3 Trademark signals (re-check on USPTO)

Secondary index entries (not a substitute for TESS/TSDR):

- **CALLIT**, US serial **99814111**, filed **Sunday, May 10, 2026**, status described as “NEW APPLICATION – RECORD INITIALIZED NOT ASSIGNED TO EXAMINER.” Class 42: *“Providing online, non-downloadable software for creating, trading, and resolving prediction markets on the outcomes of future events using blockchain technology.”* Individual applicant, Celina, TX. Block-letter word mark; pseudo-mark “CALL IT.” Source: [furm.com record](https://furm.com/trademarks/callit-99814111). Official lookup: [TSDR](https://tsdr.uspto.gov/) (search serial 99814111) and [USPTO Trademark Search](https://tmsearch.uspto.gov/).  
  This is pending, not a registration, but it is in a **closely related** software description (prediction markets). Priority and likelihood-of-confusion analysis is for counsel.

- **CALLED IT.**, US serial **99857117**, filed June 1, 2026, Class 41 education/entertainment services (secondary index: [furm.com](https://furm.com/trademarks/called-it-99857117)). Adjacent wording.

There are likely additional live or dead “CALL IT” marks in other classes. This pass did not exhaust the federal register, state registers, or common-law use.

---

## 2. Alternative A — Dibs

- **dibs.com:** registered (RDAP) since May 18, 1995; expiry May 19, 2027 (ET). Long-standing commercial domain (historically associated with 1stDibs).
- **dibs.app:** registered July 21, 2023, 4:48 AM EDT; expiry July 21, 2027, 4:48 AM EDT; status active.
- **getdibs.com:** registered Feb 3, 2009; expiry Feb 3, 2028.
- **App Store collision (high):** [Dibs – Bet Smarter with AI](https://apps.apple.com/us/app/dibs-bet-smarter-with-ai/id6738373202), developer Dolores Park Labs Incorporated, Entertainment, **18+**, “Contains Gambling.” Listing describes an AI interface for **prediction-market betting** (Polymarket / CFTC-regulated markets), automated research, and share cards. This is the same broader category Callit sits next to, with real-money adjacent positioning. **Do not adopt “Dibs.”**

---

## 3. Alternative B — Clutch

- **clutch.com:** registered May 3, 1997; expiry May 4, 2029. This is a well-known existing brand (B2B reviews).
- **clutch.app:** registered Mar 11, 2022, 1:26 PM EST; expiry Mar 11, 2027, 1:26 PM EST.
- Crowded English word + a dominant .com owner = poor brand distinctiveness and a trademark/search mess. Not recommended.

---

## 4. Alternative C — Lockd

- **lockd.com:** registered Feb 9, 2000; expiry Feb 9, 2027.
- **lockd.app:** registered Mar 19, 2025, 8:02 AM EDT; expiry Mar 19, 2027, 8:02 AM EDT; client transfer prohibited.
- An existing productivity/focus product uses the Lockd string (site: [trylockd.com](https://trylockd.com/)); a UK trademark filing for Lockd software/SaaS appears in secondary indexes. Different category than betting, but the **.app is taken** and the word is a stylized “Locked,” which is weakly distinctive. Not a clean upgrade from Callit.

---

## 5. Alternative D — Sidebet

- **sidebet.com:** registered Jun 25, 2001, 2:31 PM EDT; expiry Jun 25, 2027, 2:31 PM EDT (locked flags).
- **sidebet.app:** registered Dec 14, 2023, 8:11 PM EST; expiry Dec 15, 2026, 8:11 PM EST — **expiry is soon** (mid-December 2026), but it is currently registered.
- **sidebet.io:** RDAP inconclusive (TLD RDAP 404).
- Secondary trademark indexes show a **dead** US registration for SIDEBETS (e.g. serial 85315801 in mark directories). A dead record is not a clearance. The plain English “side bet” is descriptive of the product, which is a **weak trademark** even if some domains could eventually be acquired. Descriptive names are also hard to defend against the “Called It / Callit” crowd.

---

## 6. Recommendation

**Do not treat “Callit” as a clear, long-term brand.** The working name is already colliding on three fronts at once:

1. **Product:** *Called It: Predict Friends* is a shipping iOS app with the same core promise (social, friends, bet on anything, no real money, groups, IOU-style consequences, streaks, AI suggestions).
2. **Exact word mark in Sports:** *Callit – Event Predictions* (sweepstakes) and *Call It* on Google Play.
3. **Trademark risk:** a May 10, 2026 US application for **CALLIT** covering prediction-market software, plus a **CALLED IT.** filing weeks later.

The four PLAN.md alternatives are **not better**. Dibs is already an 18+ prediction-market betting app; Clutch and Lockd and Sidebet have taken .com/.app names and/or dominant existing brands, and “side bet” is descriptive.

**Practical path:**

- Keep **Callit as the internal working name** for this build (as PLAN.md already allows a one-line rename).
- Have counsel run a full USPTO + state + common-law + app-store search before any public launch, paid ads, or trademark filing. Re-check serial 99814111 on TSDR.
- Start a short list of **coined, more distinctive** names (not English phrases like “call it,” “side bet,” “dibs”) and repeat this RDAP + store + TESS check on those. Prefer a name whose `.app` or `.com` RDAP record is truly vacant *and* that does not share a store listing in Sports/Social/Entertainment betting.
- If the founder insists on Callit publicly anyway: expect search confusion, a higher chance of App Review similarity questions, and a possible need to negotiate or rebrand later. The possibly-unregistered domains in §1.1 (e.g. `joincallit.com`, `getcallit.app`) are only a hosting consolation; they do not fix the mark conflict. Confirm at a registrar; do not contact current owners from this team (per team rules: no outbound outreach without the founder).

No domains were purchased and no one was contacted in this research.
