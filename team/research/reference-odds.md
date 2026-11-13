# Reference odds and ratings — cheapest honest stack

**TL;DR (research date: Friday, November 13, 2026, America/New_York).** Do not scrape EA, SoFIFA, or FUTBIN for FC 26 ratings — use a small seeded unofficial table, a skill slider, and the math engine (Poisson/Elo). For NBA, NFL, and other public sportsbook lines, use The Odds API’s free 500-credit month (no card); with 24h caching, Callit-scale cost is **$0 per 1,000 user-facing lookups**, and if unique events actually reach 1,000/month the reviewed paid entry is **$1.50 per 1,000 unique h2h lookups** ($30 / 20,000 credits). Skip ESPN’s unofficial endpoints (Disney Terms of Use) and the SportsDataIO free trial (scrambled data, not for display). E3 line order: user-set or accepted lines override everything; otherwise 24h cache → The Odds API (if a key is present and the bet is a real listed event) → cheapest OpenAI model (parse and estimate) → math engine as the always-on floor.

This is not legal or licensing advice. Re-check live pricing before anyone spends money. Official Odds API `/pricing` redirected to 404 on this research date; dollar figures for that vendor are from a 2026 third-party review as noted below.

---

## How “cost per 1,000 lookups” is calculated

A **lookup** here is one **cache miss**: one unique event + market set in a 24-hour window. Repeat asks from other friends for the same game are free once cached (North Star / Product decision: 24h cache).

```
cost_per_1k_unique = (paid_monthly_price / monthly_quota_units) × 1,000
```

Units depend on the vendor (credits vs objects vs requests). If 1,000 unique lookups fit inside the free quota, the cost is **$0**.

Separately, **user-facing** lookups with a 24h cache are much cheaper than unique-event math. An NFL Sunday is on the order of 16 games, not 1,000. One thousand friends asking about those games still costs ~16 units, not 1,000. That is why a friends app can live on a free tier.

---

## 1. FC 26 team ratings

As of this research date, EA’s public ratings hub is branded **EA SPORTS FC 27**, not FC 26: [ea.com/games/ea-sports-fc/ratings](https://www.ea.com/games/ea-sports-fc/ratings). There is **no public official EA ratings API**.

The **FC Community API** launched for FC 26 is not a ratings feed. It lets *approved* sites pull *account-linked Ultimate Team data* after EA login. At launch only **FUT.GG** and **FUTWIZ** were authorized; EA was not accepting other site requests. Source: [EA Forums — FC 26 Community API Update](https://forums.ea.com/blog/ea-sports-fc-game-info-hub-en/ea-sports-fc%E2%84%A2-26--community-api-update/13592541); [EA help](https://help.ea.com/en/articles/ea-sports-fc/community-api/).

**SoFIFA** documents a REST API (`api.sofifa.net`). Third-party summaries of [sofifa.com/document](https://sofifa.com/document) (the page itself returned HTTP 500 when fetched on Nov 13, 2026) describe it as free for **non-commercial** projects, with credit requirements and a 60 req/min cap. A production consumer app should not depend on it without written permission. See also [sofifa.com/help/tos](https://sofifa.com/help/tos).

**FUTBIN** terms (updated 24 Feb 2026): “No business use allowed without permission,” and **§13** prohibits scraping or data mining without written permission ([futbin.com/tos](https://www.futbin.com/tos)).

**Callit v1 (also recorded in the Product decisions log):** no scraping. Ship a **small first-party seed table** of popular clubs (unofficial estimates, clearly labeled, not presented as EA IP), a skill slider, and Poisson/Elo math. Optional: a one-shot cheap-model web estimate, 24h ephemeral cache, labeled unofficial — do not persist a scraped ratings database.

Cost: **$0 per 1,000 FC lookups**.

---

## 2. Vendor comparison (NBA / NFL / public sportsbook lines)

| Vendor | Free tier | Paid entry (public) | Cost per 1,000 unique lookups (24h cache) | Legality / terms | Coverage |
|---|---|---|---|---|---|
| **The Odds API** ([docs](https://the-odds-api.com/liveapi/guides/v4/), [terms](https://the-odds-api.com/terms-and-conditions.html), updated 31 Aug 2026) | Reviewer-reported **500 credits/mo**, no card, resets on the 1st ([SportsAPIs.dev 2026 review](https://sportsapis.dev/apis/the-odds-api)). Official `/sports` list calls are free. Official `/pricing` was 404 on this date. | Reviewer: **$30 / 20,000 credits**. Official homepage shows 20K / 100K / 5M plan *sizes* but no dollar amounts in the fetched HTML. | **Default Callit call** (`markets=h2h`, `regions=us`) = **1 credit** ([official quota math](https://the-odds-api.com/liveapi/guides/v4/): `cost = markets × regions`). Free covers 500 unique events/mo = **$0**. If volume hits 1,000 unique h2h lookups/mo: `($30 / 20,000) × 1,000 = $1.50`. If you also pull spreads+totals (3 credits): **$4.50**. Historical odds are 10× and paid-only. | Commercial use in a user-facing app is **permitted**. Do not resell or redistribute as a raw data feed / competing API. Attribution optional. Data is aggregated from public sources; The Odds API is not a sportsbook. | 100+ sports and 100+ books (NFL, NCAAF, NBA, NCAAB, MLB, NHL, soccer, etc.). Native American or decimal odds. Props on selected sports/books. |
| **SportsGameOdds** ([pricing](https://sportsgameodds.com/pricing), [terms](https://sportsgameodds.com/terms), v3, 23 Jun 2026) | **Amateur $0:** 2,500 objects/mo, 10 req/min, 10-min updates, **8 leagues / 9 books** (confirm the current 8 at signup). One event, however many markets/books, counts as **1 object**. | **Rookie $99/mo:** 100,000 objects, 50 req/min, 3-min updates, 17 leagues / 77 books. Pro $299/mo unlimited objects (shared hourly/daily caps on the pricing FAQ). | Free covers 2,500 unique events/mo, so 1,000 lookups = **$0**. Paid unit cost: `($99 / 100,000) × 1,000 = $0.99`. Better unit economics than Odds API if you want many markets per game, but the first paid jump is $99. | Limited, revocable license during the subscription. Commercial use in apps that provide “material value independent of the Service” is contemplated. No resale, redistribution, white-label, or competing feed; no training models that replicate the service. Users must be 18+. | Spreads, moneylines, O/U, live, props, alt lines, fair odds, consensus. Free-tier league list is narrow versus The Odds API. |
| **API-Sports** (API-Football [pricing](https://www.api-football.com/pricing) + [terms](https://www.api-football.com/terms); API-NFL guide [7 Aug 2026](https://www.api-football.com/news/post/how-to-get-started-with-api-nfl-the-complete-beginners-guide); [api-sports.io](https://api-sports.io/): 100 req/day **per API**, no card) | **$0, 100 requests/day per API**, reset 00:00 UTC, unused days do not roll over. All endpoints, including pre-match and live odds, but free seasons/history are limited. Odds history retained **7 days**. | **API-Football Pro $16/mo** for 7,500 req/day (Ultra $26 / 75k; Mega $36 / 150k). **API-NFL Pro $15/mo** for 7,500/day (Ultra $25; Mega $35) per the official NFL guide. Basketball paid pages have listed ~$15 Pro in prior fetches; re-check [api-basketball.com/pricing](https://www.api-basketball.com/pricing). Plans appear **per sport API**, though one account/key can call each product. | If 1,000 unique lookups are spread over the month (~34/day), they **fit the free 100/day** = **$0** — a 1,000-request day would not. Football Pro unit cost: `$16 / (7,500 × 30) × 1,000 ≈ $0.07`. Covering NFL + NBA + soccer at Pro would be three subscriptions (~$15+$15+$16) if billed separately. Paginated odds (10 fixtures/page) can burn extra requests on slate pulls; prefer per-fixture odds. | Apps/sites/fantasy projects are contemplated; **direct resale is banned**. Operator **does not grant a publication license**; leagues may hold IP. Terms warn that use for **betting platforms**, broadcast, fantasy, or mass media **may require additional licenses** from rights holders ([terms](https://www.api-football.com/terms), last updated 21 May 2025). Counsel should read that clause before relying on this in a betting-style app. | Football: 1,200+ leagues, odds, predictions. API-NFL: NFL + NCAA, bookmaker odds, `https://v1.american-football.api-sports.io`. Separate basketball / NBA APIs. Broader *stats* than The Odds API; odds are one feature, not the whole product. |
| **SportsDataIO trial / Discovery Lab / commercial** ([developers](https://sportsdata.io/developers), [Discovery Lab](https://discoverylab.sportsdata.io/), [NFL trial](https://sportsdata.io/cart/free-trial/nfl)) | **Free trial:** all endpoints, all 13 sports, **scrambled** player names/scores/stats — official page: “Data is not real — cannot be used for analysis or display.” Small daily call limit, no SLA. Replay is historical, not current-day. Discovery Lab also advertises **last season’s data free**. | **Discovery Lab** is self-serve, **next-day delayed**, 100–1,000 calls/day, 8 sports (NFL, NBA, MLB, NHL, CFB, CBB, Golf, NASCAR), **not licensed for commercial redistribution**, aimed at personal/hobby use. Public dollar amounts were **not** in the fetched official Lab page; a 30 Oct 2026 third-party check of their public pages listed Fantasy **$99/mo** and Fantasy+Odds **$149/mo** ([GridIron comparison](https://www.gridirondata.com/pages/nfl-data-api-pricing.html)). **Commercial live odds:** contact sales, no public price. | Trial: **not usable** for real lookups (scrambled). Discovery Lab, if the $149 Fantasy+Odds figure holds and you got 1,000 calls/day: `$149 / (1,000 × 30) × 1,000 ≈ $4.97`; at the 100/day floor: `$149 / 3,000 × 1,000 ≈ $49.67`. Plus a **one-day delay**, so it cannot price tonight’s game today. Commercial: **unknown** (sales quote). | Trial/Dev Key: integration testing only. Discovery Lab: personal/hobby, no commercial redistribution, delayed. Live commercial odds need a **sales agreement**. Too expensive and too restricted for Callit v1. | Deep NFL/NBA league APIs (odds, props, pbp) on paid commercial; not on the usable free path. |
| **ESPN unofficial endpoints** (community docs, e.g. [pseudo-r/Public-ESPN-API](https://github.com/pseudo-r/Public-ESPN-API), [Morgyn I/O writeup](https://morgyn.io/post/espn-hidden-api)) | Apparent **$0**, no key. Example: `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard` and the NBA equivalent under `/basketball/nba/`. ESPN retired its official public developer program years ago (community accounts: keys off in 2014). | None. Unsupported, can change or 403 without notice. Scoreboard payloads are scores/schedules; they are **not a sportsbook odds API**. | **$0**, and **do not use it in production.** | **Do not integrate.** Disney Terms of Use ([disneytermsofuse.com/english](https://disneytermsofuse.com/english/), last updated 24 May 2024) apply to **ESPN-branded** products and restrict automated access, copying, and extraction (robots, spiders, scripts, scraping / data mining). Community wrappers themselves warn the endpoints are unofficial and “public” only in the sense of being reachable, not permitted. | NFL, NBA, MLB, NHL, college, some soccer scoreboards — unofficial, unstable, not licensed. |
| **First-party math fallback** (always on) | **$0**, no key, works offline. | n/a | **$0**. | First-party code; no third-party data license. | Any bet type, including pickup, FC 26, chores, eating. See §4. |

---

## 3. Recommendation

**Ship this stack, in this order:**

1. **Math engine always on** (Elo / smoothed H2H, Poisson totals, binomial props, vig-free American + decimal). This is the product for FC 26, pickup hoops, and anything that is not a listed book event.
2. **The Odds API free tier** for real NBA, NFL, and other listed sports, once Akhil provides a key (optional; matches the Product decisions log). Default query: one sport key, `regions=us`, `markets=h2h`, `oddsFormat=american`. Add `spreads,totals` only when the user asked for a number. Cache 24h. Convert book prices to **vig-free** probabilities before blending with the math prior.
3. **Do not** scrape EA / SoFIFA / FUTBIN, **do not** call ESPN unofficial endpoints, **do not** display SportsDataIO trial data.

**Why this one, not SportsGameOdds or API-Sports:** one key covers NFL + NBA + soccer; official docs give exact credit math and native American odds; terms explicitly allow commercial use in a mobile/web app (no raw-feed resale). At friends-app volume with 24h cache, the free 500 credits are enough, so **cost per 1,000 user-facing lookups is $0**. If unique events ever exceed 500/month, the reviewed paid step is **$30 (~$1.50 per 1,000 unique h2h lookups)** — still cheaper than SportsGameOdds’ $99 entry, and without API-Sports’ per-sport subscriptions or the “betting platforms may need additional licenses” clause. SportsGameOdds is the best **backup vendor** if Odds API credits run out and you want many markets per event for $0 up to 2,500 objects.

Re-confirm The Odds API’s live price table before paying (official pricing URL was 404 on Nov 13, 2026).

---

## 4. Math fallback (zero keys)

- **H2H record:** `p = (w + 2) / (n + 4)` (weak Laplace prior). 7/10 → 0.643, not 0.70, unless the user overrides.
- **Elo / skill gap:** `P(A) = 1 / (1 + 10^(-(R_A - R_B)/400))` — [FiveThirtyEight NFL Elo](https://fivethirtyeight.com/features/introducing-nfl-elo-ratings/).
- **Fair odds:** decimal `= 1/p`; American `= -100*p/(1-p)` if `p ≥ 0.5`, else `+100*(1-p)/p`. See [Teacher’s Bet formulas](https://teachersbet.com/formulas).
- **Vig-free from books:** `q_i = 1/decimal_i`, `p_i = q_i / sum(q)`. [Margin-removal overview](https://impliedscore.com/bookmaker-margin-removal-methods/).
- **FC / soccer totals:** expected goals from seed ratings + skill gap → Poisson score matrix → ML/draw + O/U 2.5/3.5/4.5 (line nearest 50%).
- **Shooting props:** binomial from stated make-rate (AJ 8/20, Rishi 12/20, O/U 15.5 of 30).
- Clamp `p` to 1%–99% and always attach a one-line why.

---

## 5. Integration note for cbet E3

E3 is OpenAI-only odds *generation* (`OPENAI_MODEL`, strict JSON, zod, per-user `AI_DAILY_LIMIT`, ≤6s, math always). This layer is the **optional reference enricher** that the model (or a pre-step) may call when the parsed bet names a real, in-season event. It must fail soft into math. No Anthropic paths.

**Env vars (suggested names — do not invent others in v1):**

| Name | Role |
|---|---|
| `ODDS_API_KEY` | The Odds API key. If unset, skip the provider. |
| `ODDS_API_BASE` | Optional, default `https://api.the-odds-api.com`. |
| `ODDS_API_REGIONS` | Optional, default `us`. |
| `ODDS_CACHE_TTL_SECONDS` | Optional, default `86400` (24h). |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Already specified by E3 / North Star (cheapest model). |
| `AI_DAILY_LIMIT` | Already specified by E3. |

Do not add `API_SPORTS_*`, SportsDataIO, or ESPN env vars in this pass.

**Cache key (reference odds, distinct from the E3 prompt cache):**

```
odds:v4:{sport_key}:{away_norm}:{home_norm}:{commence_yyyy_mm_dd}:{markets}:{regions}
```

Normalize team names (lowercase, strip punctuation, map common abbreviations). TTL 24h. Cache only successful JSON. The E3 *model* cache remains “normalized prompt → structured bet” as in the backlog; do not fold API payloads into that key.

**Fallback order (every create).** Product correction (decisions log, Fri Nov 13, 2026, America/New_York): user-set or accepted lines override everything; otherwise cache, then The Odds API for real sports, then the cheapest OpenAI model to parse and estimate, then the math engine as the floor.

1. **User-set or accepted line (override).** If the creator typed or edited the line, or a participant’s proposed line was accepted (E5), use that line. It beats cache, The Odds API, the model, and the math engine.
2. **Otherwise, reference-odds cache hit** for this event + markets (24h TTL).
3. **Otherwise, The Odds API for real sports.** If `ODDS_API_KEY` is set **and** the bet parses to a listed real-world event (NFL/NBA/etc.), call The Odds API (`/v4/sports/{sport}/odds?regions=us&markets=h2h&oddsFormat=american`). On 429 / `OUT_OF_USAGE_CREDITS` / timeout / non-2xx: skip to 4.
4. **Otherwise, cheapest OpenAI model** (`OPENAI_MODEL`): parse the prompt and estimate a structured line (zod-validated, cached by normalized prompt, `AI_DAILY_LIMIT`, timeout <= 6s). On timeout / cap / invalid JSON: skip to 5.
5. **Math engine as the floor (always).** For FC 26, use the seed table + skill slider / user overalls — never a scrape. If priors are too thin, emit an even-money line marked “gut-feel prior” and let the user edit. That edit becomes a user-set override on the next pass.

Surface the source in the why-string: `user`, `reference:the-odds-api`, `estimate:openai`, or `estimate:math`. Never link out to a sportsbook. Never block bet creation on a missing key or a failed lookup.
