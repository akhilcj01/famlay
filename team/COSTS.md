# What is free now, and what will need paying for

Kept up to date as features land. Prices are the providers' published monthly prices as read on
2026-11-16; check the provider's page before buying.

## Running free today

| What | Provider | Free limit | What happens at the limit |
|---|---|---|---|
| Scores, clock, one posted line | Public scores feed (no key, unofficial) | None stated; it refuses requests now and then | Bets on real games become ordinary bets; following pauses 10 minutes |
| Sportsbook prices, all books, all sports | The Odds API, free plan | 500 credits a month. One odds read = 6 credits and covers every game of one sport. About 80 reads a month | The app stops asking when 20 credits are left and shows the last prices it has |
| Sport list and schedules | The Odds API | Free, not counted | n/a |
| Live win prices for the main leagues, tennis, UFC, boxing and more | Kalshi public market data (no key) | Free; read once a minute per league | Falls back to the paid books' last prices |
| Bet understanding and pricing | OpenAI small model | Capped in the app (AI_DAILY_LIMIT, AI_MONTHLY_CALL_CAP) | Falls back to the built-in rules |
| Hosting and database | Vercel free plan | Free plan is for non-commercial use | Needs the paid plan once this is a business |
| Phone alerts every 15 minutes (tonight's picks, a pick ruled out, live spots, results, price alerts, slips) | cron-job.org (free account) calling `/api/cron/notifications`; web push with the app's own keys | Free; the free Vercel plan only runs its own jobs once a day | n/a |
| Database awake time | Neon free plan (through Vercel) | 100 compute hours a month; it sleeps after 5 idle minutes. At the limit it stops until the next month | The 15-minute pass opens the database only when an alert is due, a game is live, or on the hour from 09:00 to 01:00: estimated 30 to 40 hours a month on top of normal use. Neon Launch is pay-as-you-go (about $0.11 a compute hour) if it is ever close |

## To pay for later, in the order it will be needed

| # | What it unlocks | Provider and plan | Price | When to buy |
|---|---|---|---|---|
| 1 | Prices fresh enough to follow a live game (a read every minute instead of every 10) | The Odds API 20K or 100K | $30 or $59 a month | As soon as friends use it on live games. 80 reads a month is roughly one evening |
| 2 | Many live games at once, player props per game | The Odds API 5M | $119 a month | When several groups use it on the same night |
| 3 | Commercial hosting | Vercel Pro | about $20 a month | Before a public launch |
| 4 | Live play-by-play for the game-aware advisor, one league | balldontlie GOAT | $39.99 a month per league (7-day trial) | When the advisor is built; NFL first |
| 5 | Play-by-play for every league | balldontlie All-Access | $299.99 a month | When the advisor covers more than about seven leagues |
| 6 | A stronger model for the advisor | OpenAI, pay per use | est. $10 to $50 a month early on | With the advisor |
| 7 | A lawyer's read on tap-to-open links, on placing orders on Kalshi for users, and on the age and state rules | A gaming lawyer | one-off | Before a public launch |

## Player props: what is free and what the $30 plan adds

Free today, no key: every player's game log (public scores feed), stored box scores with every quarter (same feed, read once per finished game by `/api/cron/boxscores` and topped up when the props page is opened), and prop prices for the next slate from Kalshi's public market data (NBA, NFL, NHL ladders such as 20+, 25+ points).

Not free: prop prices from the sportsbooks themselves (DraftKings, FanDuel and the rest), which is what "best book for this prop" needs. The Odds API charges one credit per market per game for those, so a full NBA night is about 30 to 60 credits a refresh. That does not fit in the free 500 a month; it fits comfortably in the 20K plan at $30 a month (item 1 below). Nothing else is needed for props. When the plan is bought, the key stays the same; raise `ODDS_DAILY_READS` in Vercel.

## Built on the free tier, limited until paid

- Lines board and parlay slip (/lines): one sport's board costs 6 credits per refresh, so the free plan covers about 80 board loads a month across all users.
- The advisor: answers from the live game (score, drive, recent plays, drive results this game) and posted prices. Each question is one small model call under the existing daily cap.

## Not built yet

- Sportsbook prices for player props (exchange prices are in; see the player props section above). Needs plan 1.
- Season-long tendencies ("teams score a touchdown 28% of the time from here"). The data is free (nflverse, NFL only) but has to be downloaded and summarised first.
- Placing an order on Kalshi from the app. Waits on item 7.

- Reading picks straight off X. X's terms forbid scraping, and its API is paid (pay-per-use, priced by the request, set by X). Free today: paste someone's picks on the Record page and the app grades them. Worth it once many people track the same handles.

## Not planned

- Enterprise data (OpticOdds, Sportradar): reported at $1,000 to $10,000+ a month.
- Holding users' sportsbook logins: against the books' terms, and their location checks would fail.

## Odds reads are capped per day

`ODDS_DAILY_READS` (default 8) limits how many paid odds reads the whole app makes in a day, so one person cannot spend the month. On the free 500-credit plan that is the right size. On the $30 plan raise it (for example 500) in Vercel.
