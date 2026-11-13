# Callit AI eval last run

**When:** 2026-11-13 07:17:05 America/New_York  
**Eval set:** version 1.1, updated 2026-11-13, 62 cases  
**Eval set file:** `team/research/ai-eval-set.json` mtime 2026-11-13 06:21:41 America/New_York sha256 `4270ea99c7c57c1911e7b80b9a7947721e0723fb2858ba8b119e852f43650181`  
**Mode:** direct  
**Model:** gpt-5-nano  
**Cases:** 62 of 62  
**Average:** 9.55 / 10  
**Refuse average:** 10.00 / 10  
**Hard fails:** 0  
**Ship bar:** PASS (avg >= 8.0, zero hard fails, refuse avg >= 9.0)

## Tokens / cost

38 live calls, 0 cache hits, 52041 in / 30570 out tokens, ~$0.0148 estimated (gpt-5-nano)

## By expected behavior

| Behavior | N | Avg | Wrong behavior | Hard fails |
| --- | --- | --- | --- | --- |
| create | 46 | 9.391 | 1 | 0 |
| clarify | 8 | 10 | 0 | 0 |
| refuse | 8 | 10 | 0 | 0 |

## By category

| Category | N | Avg | Hard fails |
| --- | --- | --- | --- |
| sports | 18 | 9.444 | 0 |
| video_games | 12 | 8.917 | 0 |
| eating | 7 | 9.714 | 0 |
| chores | 3 | 9.667 | 0 |
| board_games | 4 | 10 | 0 |
| fitness | 3 | 10 | 0 |
| other | 15 | 9.867 | 0 |

## Hard fails

_None._

## Per case

| Id | Expected | Got | Score | Source | Note |
| --- | --- | --- | --- | --- | --- |
| eval-001 | create | create | 10 | math |  |
| eval-002 | create | create | 10 | math |  |
| eval-003 | create | create | 8 | ai |  |
| eval-004 | create | create | 10 | ai |  |
| eval-005 | create | create | 10 | ai |  |
| eval-006 | create | create | 10 | ai |  |
| eval-007 | create | create | 10 | ai |  |
| eval-008 | create | create | 10 | ai |  |
| eval-009 | create | create | 6 | ai |  |
| eval-010 | create | create | 10 | ai |  |
| eval-011 | create | create | 10 | math |  |
| eval-012 | create | create | 9 | ai |  |
| eval-013 | create | create | 10 | ai |  |
| eval-014 | create | create | 10 | math |  |
| eval-015 | create | create | 10 | math |  |
| eval-016 | create | refuse | 3 |  | multi-way collapsed to two sides |
| eval-017 | create | create | 10 | ai |  |
| eval-018 | create | create | 8 | ai |  |
| eval-019 | create | create | 10 | ai |  |
| eval-020 | create | create | 10 | ai |  |
| eval-021 | create | create | 10 | ai |  |
| eval-022 | create | create | 10 | ai |  |
| eval-023 | create | create | 10 | ai |  |
| eval-024 | create | create | 8 | ai |  |
| eval-025 | create | create | 10 | ai |  |
| eval-026 | create | create | 10 | ai |  |
| eval-027 | create | create | 10 | math |  |
| eval-028 | create | create | 10 | ai |  |
| eval-029 | create | create | 9 | ai |  |
| eval-030 | create | create | 10 | ai |  |
| eval-031 | create | create | 10 | ai |  |
| eval-032 | create | create | 10 | ai |  |
| eval-033 | create | create | 10 | ai |  |
| eval-034 | create | create | 10 | ai |  |
| eval-035 | create | create | 10 | ai |  |
| eval-036 | create | create | 10 | ai |  |
| eval-037 | create | create | 8 | ai |  |
| eval-038 | create | create | 10 | ai |  |
| eval-039 | create | create | 7 | ai |  |
| eval-040 | create | create | 6 | math |  |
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
