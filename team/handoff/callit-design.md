# Callit Design handoff (Nov 13, 2026)

## Done (on main)
- D5, D5b (one head-to-head rule, /r/[token] rivalry links, lead moment), P3 copy and spacing fixes.

## Half-done (not merged, nothing green-verified after the last WIP)
- design-d8 (worktree /workspace/callit-d8, tip 5139ed8): Phosphor badges, group icons (iconKey), monogram avatars, emoji and em dash purge, migration 0007. Was green (872 tests, build) but is based on 8ff2176, before main's 5755e53.
- design-d9 (worktree /workspace/callit-d9, tip 03f5117, built on 113b26e): components/create/types.ts (a5d0b5b, matches team/research/voice-to-bet-spec.md) plus a WIP glass dark reskin across app/ and components/. Unverified: tsc, tests and build not run on the WIP commit.

## Next steps (paste into Claude Code from the repo root)
1. "Check out design-d8 and rebase it onto main. Keep migration order 0005, 0006 (RecapSnapshot), 0007 (avatar_icon_system). Run npx tsc --noEmit, npx vitest run and npm run build; fix anything red. Then merge to main."
2. "Rebase design-d9 onto the new main (dropping the D8 commits already merged). Resolve conflicts keeping main's privacy pass 5 logic. Then run tsc, vitest and build and fix every failure, styling only, no parser, API, schema or odds changes."
3. "Finish the glass dark reskin using the tokens in team/research/redesign-references.md: background #0A0B0D, surfaces #111316/#171A1E/#1F2328, lines #24282E, text #F2F4F7/#A9B0BA/#6B727D; color only Yes #1FD69A and No #FF4D5E; primary button uses the text color; card radius 6/10/14 max; bet types, sides, lines and filters as small full-radius pills; avatars as circles; glass = surface-2 at ~70% with backdrop blur on sheets and the sticky ticket. No emojis, no bold (max weight 500-600 for display numbers), no big rounded blocks. Use the frontend-design, minimalist-ui, high-end-visual-design and polish skills in ~/.claude/skills."
4. "Build presentational create components against components/create/types.ts: BetSection, SidesPills, ChanceSlider (percent bar, both sides), LinePills (parlay multi-select), FollowUpPrompt, MicButton with the prompt 'What's the line today?'. New-bet entry shows the 9 top-level pills from team/research/bet-types.json, pickup basketball first. Wire them to the voice-bet branch's parser output."
5. "Screenshot home, new bet, bet page, groups and rivalry at 390 and 1280 with Playwright and fix anything cramped, clipped or off-grid."
6. Later: optional avatar color or icon picker at signup and in settings; one-at-a-time celebration queue (result, lead moment, badge) so overlays do not stack at z-80; replace text arrows with Phosphor carets; one streak format (W3/L2).
