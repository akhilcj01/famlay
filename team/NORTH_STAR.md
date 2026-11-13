# Callit — North Star (from Akhil, the founder). Every bot checks work against this.

Goal: ship to real users ASAP, polished and production-ready, not a throwaway MVP.

What it is: a custom betting app for friends. Bet on ANYTHING: sports, video games (FC 26 team vs team), pickup basketball (AJ 8/20 threes vs Rishi 12/20, O/U 15.5 makes out of 30), board games, how fast someone eats a meal, any wild idea.

Must-haves:
1. Dead easy to create a bet: describe the game + lines in your head, AI turns it into lines/odds in seconds.
2. AI odds: agents look up real-world reference odds when relevant (FIFA/FC odds for chosen teams), factor in user input (skill gap, "Akhil won 7 of last 10 vs TJ" -> ~70%), and generate lines (O/U 3.5 goals, props). Use the CHEAPEST OpenAI model (OPENAI_API_KEY, OPENAI_MODEL in .env); keep cost minimal; math fallback always works.
3. Live odds; people can add their own lines/odds to a bet.
4. Share to friends (links, share cards) — sharing is the marketing engine.
5. Friends pick sides. Stakes: money (tracked), meals, cents, or just for fun/bragging rights.
6. ACTIVE LEDGERS are the hero feature: Venmo-like feed + rivalry ledger (me vs each friend, how many times I've beaten them), 1v1 and group bets.
7. Custom groups with leaderboards (total bets won per person per group).
8. Badges / achievements.
9. Personalization: app learns the user and suggests bets they'd want to make; a "Spotify Wrapped"-style recap.
10. Feels like a game, addictive, want to come back: 3D figures, great animations, game-like.

Design tone: Kalshi / Novig market-style + Venmo social ledger. Dark, sharp, numbers-first. NO AI slop (no generic gradients, purple-blob hero, emoji soup, cookie-cutter cards).

Later: possibly real-money betting (legal scope TBD; do not build payments now).
