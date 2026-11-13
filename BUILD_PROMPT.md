You are building an MVP from scratch in the current directory. Read PLAN.md first; it is the spec. Build all of it.

Requirements:
- Next.js (latest, App Router) + TypeScript + Tailwind + Framer Motion + Prisma with SQLite. Put the app in this directory (not a subfolder). Keep PLAN.md.
- App name "Callit" defined in ONE config constant so it is easy to rename.
- Visual tone: Kalshi / Novig. Dark background, crisp type, neon-green/red accents for yes/no sides, market-style odds tiles showing American odds + implied %, smooth Framer Motion animations (bet lock-in, ledger counters ticking, win confetti, streak flames). Mobile-first, looks great on a phone.
- Features: lightweight username + emoji identity (cookie), create bet wizard with templates (Video game match e.g. FC 26 team vs team; Pickup shooting challenge e.g. "AJ makes 8/20 threes, Rishi 12/20", over/under on combined makes out of 30; Head-to-head with record e.g. "Akhil has won 7 of last 10 vs TJ"; Fully custom), AI-generated lines (moneyline, totals like over/under 3.5 goals, props), editable before sending, stakes type (money tracked only, meals, cents, for fun points), shareable bet link + copy button, friends pick sides and lock in, creator settles, groups with invite links and leaderboards, one-on-one rivalry ledger, activity feed, profile with stats.
- Odds engine in lib/odds: pure TypeScript math fallback (Bayesian H2H, Elo-style skill slider, Poisson goals model with a seeded table of ~40 popular FC 26 clubs/national teams with approximate ratings, binomial shooting props, prob->American odds with small vig option) plus an optional research step: if process.env.ANTHROPIC_API_KEY is set, call the Anthropic Messages API with the web search tool to find real reference data and return structured JSON, then feed it into the math. Show a short "why these odds" explanation. Must fully work with no API key.
- Seed script with demo users (Akhil, AJ, Rishi, TJ), a group, and a few settled + open bets so the ledger looks alive.
- README with setup: npm install, npx prisma migrate dev / db push, npm run seed, npm run dev, optional ANTHROPIC_API_KEY in .env.
- Unit tests for the odds math (vitest).
- When done, run: npm run build and the tests, fix every error until both pass. Then git init and commit.
- Finish by writing DONE.md summarizing what was built, how to run it, and any known gaps.
Work autonomously; do not ask questions.
