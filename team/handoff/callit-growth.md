# Callit Growth handoff (Nov 13, 2026)

## Done (all on main, team/research only)
- d0c221e: voice-to-bet-spec.md (the parser-output and UI-props contract), voice-evals.md (15 exact fixtures), bet-types.json (35 templates, 9 top-level pills) and bet-pills.md, ai-eval-set v1.3 (81 cases, validator OK 81/81), share and link-preview copy with no emojis or money.
- a063da4: redesign-references.md (8 references with links, plus Callit tokens: pills, circles, card radius max 14, glass on sheets and ticket only, Archivo 500-600).
- Earlier: recap-spec.md, badge-catalog.json, legal-notes.md, reference-odds.md, bet-catalog.json, name-shortlist (Rivz, Bragz).

## Half-done
- Nothing is uncommitted.

## Next steps (paste into Claude Code from ~/money-projects/custom-better)
1. "Read team/research/voice-to-bet-spec.md and create components/create/types.ts exporting the ParsedBet type with exactly those fields. Make the voice-bet parser return that type."
2. "Turn every fixture in team/research/voice-evals.md into a unit test for the voice parser (chances to 6 decimals). Run the tests and fix the parser until they pass."
3. "Load team/research/bet-types.json in the new-bet screen as category pills (pickup basketball first) and line pills with the default lines. No emojis."
4. "Apply the tokens in team/research/redesign-references.md (colors, type scale, radius, pills, glass rules) to the global CSS."
5. "Use the title 'Callit: pick your side' and the description 'Lines on tonight's pickup game. Free to play, no real money.' for the Open Graph meta on invite and bet pages."
