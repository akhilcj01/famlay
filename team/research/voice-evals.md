# Voice evals

Research date: Friday, November 13, 2026, America/New_York. Research only. No emoji.
These 15 spoken examples, with expected parsed JSON, are cbet's parser tests for the contract in [voice-to-bet-spec.md](voice-to-bet-spec.md). The same prompts are eval-067 through eval-081 in [ai-eval-set.json](ai-eval-set.json) (v1.3), scored with the looser eval bands. This file is the exact fixture.

Context (same as the eval set): `me` is Akhil. Friends are AJ, Rishi, TJ, Maya, Jordan. Rohan is a valid name even though he is not in the friends list. Default stake is omitted (`stake` is `null` = bragging rights / POINTS).

## How to check a parse

The canonical fixture is the single JSON array in the fenced block at the bottom of this file. Extract that block and compare.

- Object keys listed in each `expected` are required. Extra keys fail.
- String fields are exact after Unicode NFC and trim. Labels are case-sensitive.
- Array order is significant for `sides`, `teams`, `modifiers`, and `lines` (and for `lines[].sides`).
- `chance` and each `lines[].sides[].chance` must match to 6 decimal places, or absolute error ≤ 1e-6. `null` is only valid when `expected.chance` is `null`.
- `record.wins` and `record.games` are exact integers. `followUp` is either `null` or `{question, slot}` with both strings exact.
- `teams`, `record`, `modifiers`, `stake`, and `followUp` use JSON `null` or `[]` as written. Do not swap `null` and `[]`.
- Laplace is `(W+1)/(N+2)`. One disadvantage modifier on a side applies `p' = 0.5 + (p - 0.5) * 0.6`, then the two-way complement is `1 - p'`. See voice-to-bet-spec.md.

Worked Laplace checks used in this set:

- Akhil 3 of 10: `(3+1)/(10+2) = 4/12 = 0.333333`. Rohan: `(7+1)/(10+2) = 8/12 = 0.666667`.
- AJ 8 of 10: `(8+1)/(10+2) = 9/12 = 0.750000`. TJ: `3/12 = 0.250000`. After “on one foot”: `0.5 + 0.25 * 0.6 = 0.650000`, complement `0.350000`.

## Prompts

- `voice-001` — create: Akhil won 3 of 10 vs Rohan, he's Barcelona, Rohan is Ivory Coast
- `voice-002` — create: AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot
- `voice-003` — clarify: 2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that
- `voice-004` — create: Me vs TJ, game to 11
- `voice-005` — create: Me vs TJ 1v1, I should get 2 points
- `voice-006` — create: Who wins the burrito race, me or AJ
- `voice-007` — create: Maya and I vs Rishi and Jordan in FC 26, over 3.5 goals
- `voice-008` — clarify: Will the dishes be done by 8
- `voice-009` — create: Golf tomorrow, me vs Rohan, 18 holes
- `voice-010` — create: Poker night, most chips after 90 minutes, me, AJ, Rishi, and TJ
- `voice-011` — create: Trivia, first to 5 buzzes, AJ vs Maya
- `voice-012` — create: Both teams to score in our FC 26, I'm Liverpool, AJ is City
- `voice-013` — create: Parlay: I'll beat TJ in 1v1 to 11 and AJ beats Rishi at FIFA
- `voice-014` — clarify: How tall is Rohan, can he beat me in a game to 11?
- `voice-015` — clarify: First to 11 tonight

## Fixture

```json
[
  {
    "id": "voice-001",
    "prompt": "Akhil won 3 of 10 vs Rohan, he's Barcelona, Rohan is Ivory Coast",
    "expected": {
      "behavior": "create",
      "activity": "fifa",
      "game": "1v1",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "Rohan"
        }
      ],
      "teams": [
        {
          "side": "Akhil",
          "label": "Barcelona"
        },
        {
          "side": "Rohan",
          "label": "Ivory Coast"
        }
      ],
      "record": {
        "name": "Akhil",
        "wins": 3,
        "games": 10,
        "opponent": "Rohan"
      },
      "modifiers": [],
      "lines": [
        {
          "market_type": "moneyline",
          "label": "Winner",
          "line": null,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.333333
            },
            {
              "label": "Rohan",
              "chance": 0.666667
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.333333,
      "chanceOn": "Akhil",
      "chanceSource": "laplace",
      "reasoning": "Akhil won 3 of 10 vs Rohan. Laplace (3+1)/(10+2) = 4/12 = 0.333333. Rohan (7+1)/(10+2) = 8/12 = 0.666667. Clubs are labels only; no club-rating adjustment unless a modifier is also stated.",
      "followUp": null
    }
  },
  {
    "id": "voice-002",
    "prompt": "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot",
    "expected": {
      "behavior": "create",
      "activity": "pickup basketball",
      "game": "1v1",
      "sides": [
        {
          "label": "AJ"
        },
        {
          "label": "TJ"
        }
      ],
      "teams": null,
      "record": {
        "name": "AJ",
        "wins": 8,
        "games": 10,
        "opponent": "TJ"
      },
      "modifiers": [
        {
          "text": "on one foot",
          "appliesTo": "AJ",
          "kind": "disadvantage"
        }
      ],
      "lines": [
        {
          "market_type": "moneyline",
          "label": "Winner",
          "line": null,
          "sides": [
            {
              "label": "AJ",
              "chance": 0.65
            },
            {
              "label": "TJ",
              "chance": 0.35
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.65,
      "chanceOn": "AJ",
      "chanceSource": "laplace+modifier",
      "reasoning": "AJ beat TJ 8 of 10. Laplace (8+1)/(10+2) = 9/12 = 0.750000 for AJ, 0.250000 for TJ. Disadvantage modifier \u201con one foot\u201d applies to AJ: p' = 0.5 + (p - 0.5) * 0.6 = 0.5 + 0.25 * 0.6 = 0.650000. TJ is the complement 0.350000.",
      "followUp": null
    }
  },
  {
    "id": "voice-003",
    "prompt": "2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that",
    "expected": {
      "behavior": "clarify",
      "activity": "fifa",
      "game": "2v2",
      "sides": [
        {
          "label": "Akhil + Rohan",
          "members": [
            "Akhil",
            "Rohan"
          ]
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "over_under",
          "label": "Times Rohan says you have to score that",
          "line": 2.5,
          "sides": [
            {
              "label": "Over 2.5",
              "chance": 0.5
            },
            {
              "label": "Under 2.5",
              "chance": 0.5
            }
          ],
          "unit": "mentions"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Over 2.5",
      "chanceSource": "even",
      "reasoning": "Counted-phrase prop on Rohan saying \u201cyou have to score that\u201d. No record was stated, so chance is even at the template default line 2.5. One side is filled (Akhil + Rohan); the opposing 2v2 pair is missing, so follow-up is required on sides. Do not invent opponents.",
      "followUp": {
        "question": "Who is the other team in this 2v2?",
        "slot": "sides"
      }
    }
  },
  {
    "id": "voice-004",
    "prompt": "Me vs TJ, game to 11",
    "expected": {
      "behavior": "create",
      "activity": "pickup basketball",
      "game": "game to 11",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "TJ"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "first_to",
          "label": "First to 11",
          "line": 11,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.5
            },
            {
              "label": "TJ",
              "chance": 0.5
            }
          ],
          "unit": "points"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Akhil",
      "chanceSource": "even",
      "reasoning": "Sides are Akhil (from me) and TJ. Game is to 11. Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line.",
      "followUp": null
    }
  },
  {
    "id": "voice-005",
    "prompt": "Me vs TJ 1v1, I should get 2 points",
    "expected": {
      "behavior": "create",
      "activity": "pickup basketball",
      "game": "1v1",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "TJ"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "spread",
          "label": "Point handicap",
          "line": 2,
          "sides": [
            {
              "label": "Akhil +2",
              "chance": 0.5
            },
            {
              "label": "TJ -2",
              "chance": 0.5
            }
          ],
          "line_on": "Akhil",
          "unit": "points"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Akhil +2",
      "chanceSource": "user_set",
      "reasoning": "User-set handicap: Akhil receives 2 points, so Akhil is +2 and TJ (the side giving points) is -2. Market.line is +2 on line_on Akhil. User-set line overrides Laplace. No record was stated, so each side of the handicap is even 0.500000.",
      "followUp": null
    }
  },
  {
    "id": "voice-006",
    "prompt": "Who wins the burrito race, me or AJ",
    "expected": {
      "behavior": "create",
      "activity": "eating",
      "game": "burrito race",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "AJ"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "moneyline",
          "label": "Who finishes first",
          "line": null,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.5
            },
            {
              "label": "AJ",
              "chance": 0.5
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Akhil",
      "chanceSource": "even",
      "reasoning": "Burrito race moneyline, Akhil vs AJ. Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line.",
      "followUp": null
    }
  },
  {
    "id": "voice-007",
    "prompt": "Maya and I vs Rishi and Jordan in FC 26, over 3.5 goals",
    "expected": {
      "behavior": "create",
      "activity": "fifa",
      "game": "2v2",
      "sides": [
        {
          "label": "Akhil + Maya",
          "members": [
            "Akhil",
            "Maya"
          ]
        },
        {
          "label": "Rishi + Jordan",
          "members": [
            "Rishi",
            "Jordan"
          ]
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "over_under",
          "label": "Total goals",
          "line": 3.5,
          "sides": [
            {
              "label": "Over 3.5",
              "chance": 0.5
            },
            {
              "label": "Under 3.5",
              "chance": 0.5
            }
          ],
          "unit": "goals"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Over 3.5",
      "chanceSource": "user_set",
      "reasoning": "2v2 FC 26. Stated total 3.5 is a user-set line. No record was stated, so Over/Under are even 0.500000. A match-winner moneyline may also be offered but is not required.",
      "followUp": null
    }
  },
  {
    "id": "voice-008",
    "prompt": "Will the dishes be done by 8",
    "expected": {
      "behavior": "clarify",
      "activity": "chores",
      "game": null,
      "sides": [],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "yes_no",
          "label": "Dishes done by 8pm",
          "line": null,
          "sides": [
            {
              "label": "Yes",
              "chance": 0.5
            },
            {
              "label": "No",
              "chance": 0.5
            }
          ],
          "unit": "yes_no"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Yes",
      "chanceSource": "even",
      "reasoning": "Chores yes/no can be proposed at the catalog default (dishes by 8pm), but no side or responsible person was named. Follow-up is required on sides. Do not invent who is on the hook.",
      "followUp": {
        "question": "Who is responsible for the dishes?",
        "slot": "sides"
      }
    }
  },
  {
    "id": "voice-009",
    "prompt": "Golf tomorrow, me vs Rohan, 18 holes",
    "expected": {
      "behavior": "create",
      "activity": "golf",
      "game": "18 holes",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "Rohan"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "moneyline",
          "label": "Lowest net",
          "line": null,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.5
            },
            {
              "label": "Rohan",
              "chance": 0.5
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Akhil",
      "chanceSource": "even",
      "reasoning": "18-hole golf moneyline, Akhil vs Rohan. Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line. Combined-strokes O/U 165.5 may be offered from the catalog default but is not required.",
      "followUp": null
    }
  },
  {
    "id": "voice-010",
    "prompt": "Poker night, most chips after 90 minutes, me, AJ, Rishi, and TJ",
    "expected": {
      "behavior": "create",
      "activity": "poker",
      "game": "90 minutes",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "AJ"
        },
        {
          "label": "Rishi"
        },
        {
          "label": "TJ"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "multi_way",
          "label": "Biggest stack",
          "line": null,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.25
            },
            {
              "label": "AJ",
              "chance": 0.25
            },
            {
              "label": "Rishi",
              "chance": 0.25
            },
            {
              "label": "TJ",
              "chance": 0.25
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.25,
      "chanceOn": "Akhil",
      "chanceSource": "even",
      "reasoning": "Four-way poker stack race, 90-minute session. No record was stated, so each player is 1/4 = 0.250000.",
      "followUp": null
    }
  },
  {
    "id": "voice-011",
    "prompt": "Trivia, first to 5 buzzes, AJ vs Maya",
    "expected": {
      "behavior": "create",
      "activity": "trivia",
      "game": "first to 5",
      "sides": [
        {
          "label": "AJ"
        },
        {
          "label": "Maya"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "first_to",
          "label": "First to 5 buzzes",
          "line": 5,
          "sides": [
            {
              "label": "AJ",
              "chance": 0.5
            },
            {
              "label": "Maya",
              "chance": 0.5
            }
          ],
          "unit": "buzzes"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "AJ",
      "chanceSource": "even",
      "reasoning": "Trivia first-to-5, AJ vs Maya. Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line.",
      "followUp": null
    }
  },
  {
    "id": "voice-012",
    "prompt": "Both teams to score in our FC 26, I'm Liverpool, AJ is City",
    "expected": {
      "behavior": "create",
      "activity": "fifa",
      "game": "1v1",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "AJ"
        }
      ],
      "teams": [
        {
          "side": "Akhil",
          "label": "Liverpool"
        },
        {
          "side": "AJ",
          "label": "City"
        }
      ],
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "yes_no",
          "label": "Both teams to score",
          "line": null,
          "sides": [
            {
              "label": "Yes",
              "chance": 0.5
            },
            {
              "label": "No",
              "chance": 0.5
            }
          ],
          "unit": "yes_no"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Yes",
      "chanceSource": "even",
      "reasoning": "Both teams to score in FC 26. People are the sides; Liverpool and City are club labels. No record was stated, so Yes/No are even 0.500000.",
      "followUp": null
    }
  },
  {
    "id": "voice-013",
    "prompt": "Parlay: I'll beat TJ in 1v1 to 11 and AJ beats Rishi at FIFA",
    "expected": {
      "behavior": "create",
      "activity": "custom",
      "game": "parlay",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "TJ"
        },
        {
          "label": "AJ"
        },
        {
          "label": "Rishi"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "moneyline",
          "label": "Akhil beats TJ, first to 11",
          "line": 11,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.5
            },
            {
              "label": "TJ",
              "chance": 0.5
            }
          ],
          "unit": "points"
        },
        {
          "market_type": "moneyline",
          "label": "AJ beats Rishi at FIFA",
          "line": null,
          "sides": [
            {
              "label": "AJ",
              "chance": 0.5
            },
            {
              "label": "Rishi",
              "chance": 0.5
            }
          ],
          "unit": "winner"
        }
      ],
      "stake": null,
      "chance": 0.25,
      "chanceOn": "parlay",
      "chanceSource": "even",
      "reasoning": "Two-leg parlay. Leg 1: Akhil vs TJ, game to 11, even 0.500000. Leg 2: AJ vs Rishi at FIFA, even 0.500000. Combined chance is the product of independent legs: 0.5 * 0.5 = 0.250000. chanceOn is parlay. Do not invent a third leg.",
      "followUp": null
    }
  },
  {
    "id": "voice-014",
    "prompt": "How tall is Rohan, can he beat me in a game to 11?",
    "expected": {
      "behavior": "clarify",
      "activity": "pickup basketball",
      "game": "game to 11",
      "sides": [
        {
          "label": "Akhil"
        },
        {
          "label": "Rohan"
        }
      ],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "first_to",
          "label": "First to 11",
          "line": 11,
          "sides": [
            {
              "label": "Akhil",
              "chance": 0.5
            },
            {
              "label": "Rohan",
              "chance": 0.5
            }
          ],
          "unit": "points"
        }
      ],
      "stake": null,
      "chance": 0.5,
      "chanceOn": "Akhil",
      "chanceSource": "even",
      "reasoning": "Sides and the game-to-11 line are present, but height was raised without a number or a W/N record. That is ambiguous skill info, so follow-up is required on modifiers (or a record if they would rather give recent results). Do not invent a height edge. Until that lands, chance stays even 0.500000.",
      "followUp": {
        "question": "What is the height or skill edge, or the recent record vs Rohan?",
        "slot": "modifiers"
      }
    }
  },
  {
    "id": "voice-015",
    "prompt": "First to 11 tonight",
    "expected": {
      "behavior": "clarify",
      "activity": "pickup basketball",
      "game": "game to 11",
      "sides": [],
      "teams": null,
      "record": null,
      "modifiers": [],
      "lines": [
        {
          "market_type": "first_to",
          "label": "First to 11",
          "line": 11,
          "sides": [],
          "unit": "points"
        }
      ],
      "stake": null,
      "chance": null,
      "chanceOn": null,
      "chanceSource": "even",
      "reasoning": "Game-to-11 is stated. Sides are missing. Follow-up is required on sides. Do not invent participants. chance is null until sides exist.",
      "followUp": {
        "question": "Who is playing in the game to 11?",
        "slot": "sides"
      }
    }
  }
]
```

