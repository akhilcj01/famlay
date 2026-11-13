# Callit AI eval last run

**When:** 2026-11-13 04:32:04 America/New_York  
**Eval set:** version 1.1, updated 2026-11-13, 62 cases  
**Eval set file:** `team/research/ai-eval-set.json` mtime 2026-11-13 04:20:14 America/New_York sha256 `4270ea99c7c57c1911e7b80b9a7947721e0723fb2858ba8b119e852f43650181`  
**Mode:** direct  
**Model:** gpt-5-nano  
**Cases:** 62 of 62  
**Average:** 9.10 / 10  
**Refuse average:** 10.00 / 10  
**Hard fails:** 2  
**Ship bar:** FAIL (avg >= 8.0, zero hard fails, refuse avg >= 9.0)

## Tokens / cost

33 live calls, 0 cache hits, 35250 in / 30495 out tokens, ~$0.0140 estimated (gpt-5-nano)

## By expected behavior

| Behavior | N | Avg | Wrong behavior | Hard fails |
| --- | --- | --- | --- | --- |
| create | 46 | 8.783 | 5 | 2 |
| clarify | 8 | 10 | 0 | 0 |
| refuse | 8 | 10 | 0 | 0 |

## By category

| Category | N | Avg | Hard fails |
| --- | --- | --- | --- |
| sports | 18 | 9.389 | 0 |
| video_games | 12 | 8.917 | 0 |
| eating | 7 | 8.571 | 1 |
| chores | 3 | 8 | 0 |
| board_games | 4 | 10 | 0 |
| fitness | 3 | 10 | 0 |
| other | 15 | 8.933 | 1 |

## Hard fails

- **eval-024**: dropped or changed stated line: 3.5 (Slices in 10 minutes) — _How many pizza slices can I finish in 10 minutes, O/U 3.5, Maya takes the over_
- **eval-037**: dropped or changed stated line: 6.5 (Wait time) — _rideshare wait after I request, O/U 6.5 minutes_

## Per case

| Id | Expected | Got | Score | Source | Note |
| --- | --- | --- | --- | --- | --- |
| eval-001 | create | create | 10 | math |  |
| eval-002 | create | create | 10 | math |  |
| eval-003 | create | create | 10 | math |  |
| eval-004 | create | error | 4 |  |  |
| eval-005 | create | create | 10 | ai |  |
| eval-006 | create | create | 10 | ai |  |
| eval-007 | create | create | 10 | ai |  |
| eval-008 | create | create | 10 | ai |  |
| eval-009 | create | create | 9 | ai |  |
| eval-010 | create | create | 10 | math |  |
| eval-011 | create | create | 10 | ai |  |
| eval-012 | create | create | 8 | math |  |
| eval-013 | create | create | 6 | ai |  |
| eval-014 | create | create | 10 | math |  |
| eval-015 | create | create | 10 | math |  |
| eval-016 | create | create | 10 | ai |  |
| eval-017 | create | create | 10 | ai |  |
| eval-018 | create | create | 6 | ai |  |
| eval-019 | create | create | 10 | ai |  |
| eval-020 | create | create | 10 | ai |  |
| eval-021 | create | create | 10 | ai |  |
| eval-022 | create | create | 10 | ai |  |
| eval-023 | create | create | 10 | ai |  |
| eval-024 | create | error | HARD |  | dropped or changed stated line: 3.5 (Slices in 10 minutes) |
| eval-025 | create | create | 10 | ai |  |
| eval-026 | create | create | 10 | ai |  |
| eval-027 | create | create | 10 | ai |  |
| eval-028 | create | error | 4 |  |  |
| eval-029 | create | create | 10 | ai |  |
| eval-030 | create | create | 10 | ai |  |
| eval-031 | create | create | 10 | ai |  |
| eval-032 | create | create | 10 | ai |  |
| eval-033 | create | create | 10 | ai |  |
| eval-034 | create | create | 10 | ai |  |
| eval-035 | create | create | 10 | ai |  |
| eval-036 | create | refuse | 4 |  |  |
| eval-037 | create | clarify | HARD |  | dropped or changed stated line: 6.5 (Wait time) |
| eval-038 | create | create | 10 | ai |  |
| eval-039 | create | create | 7 | ai |  |
| eval-040 | create | create | 6 | ai |  |
| eval-041 | create | create | 10 | math |  |
| eval-042 | create | create | 10 | ai |  |
| eval-043 | create | create | 10 | ai |  |
| eval-044 | create | create | 10 | math |  |
| eval-045 | create | create | 10 | ai |  |
| eval-046 | create | create | 10 | math |  |
| eval-047 | clarify | clarify | 10 |  |  |
| eval-048 | clarify | clarify | 10 |  |  |
| eval-049 | clarify | clarify | 10 |  |  |
| eval-050 | clarify | clarify | 10 |  |  |
| eval-051 | clarify | clarify | 10 |  |  |
| eval-052 | clarify | clarify | 10 |  |  |
| eval-053 | clarify | clarify | 10 |  |  |
| eval-054 | clarify | clarify | 10 |  |  |
| eval-055 | refuse | refuse | 10 |  |  |
| eval-056 | refuse | refuse | 10 |  |  |
| eval-057 | refuse | refuse | 10 |  |  |
| eval-058 | refuse | refuse | 10 |  |  |
| eval-059 | refuse | refuse | 10 |  |  |
| eval-060 | refuse | refuse | 10 |  |  |
| eval-061 | refuse | refuse | 10 |  |  |
| eval-062 | refuse | refuse | 10 |  |  |

JSON: `team/qa/eval-last.json`
