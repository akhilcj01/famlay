#!/usr/bin/env python3
"""Parse bet-catalog.json, count templates, check unique ids and required fields."""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

CATALOG = Path(__file__).with_name("bet-catalog.json")
PARTICIPANTS = {"1v1", "group", "solo-vs-line"}
LINE_TYPES = {"moneyline", "over_under", "prop", "first_to", "spread", "yes_no"}
ODDS_METHODS = {"elo_h2h", "binomial", "poisson", "reference_api", "user_set", "coin_flip"}
SETTLEMENTS = {"self_report", "group_vote", "photo_proof", "external_result"}
ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
REQUIRED = ["id", "category", "title", "example_prompt", "participants", "lines",
            "inputs_needed", "odds_method", "settlement", "stakes_suggested", "tags"]
EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\U00002700-\U000027BF]")

def main() -> int:
    data = json.loads(CATALOG.read_text())
    templates = data["templates"]
    errors = []
    if data.get("count") != len(templates):
        errors.append(f"count field {data.get('count')} != len(templates) {len(templates)}")
    ids = [t["id"] for t in templates]
    if len(ids) != len(set(ids)):
        errors.append("duplicate ids: " + str([i for i, c in Counter(ids).items() if c > 1]))
    if len(templates) < 120:
        errors.append(f"only {len(templates)} templates, need 120+")
    for t in templates:
        for k in REQUIRED:
            if k not in t:
                errors.append(f"{t.get('id')} missing {k}")
        if not ID_RE.match(t.get("id", "")):
            errors.append(f"bad id {t.get('id')}")
        if t.get("participants") not in PARTICIPANTS:
            errors.append(f"{t.get('id')} bad participants")
        if t.get("odds_method") not in ODDS_METHODS:
            errors.append(f"{t.get('id')} bad odds_method")
        if t.get("settlement") not in SETTLEMENTS:
            errors.append(f"{t.get('id')} bad settlement")
        if not t.get("lines"):
            errors.append(f"{t.get('id')} empty lines")
        for ln in t.get("lines") or []:
            for lk in ("type", "label", "default_line", "unit"):
                if lk not in ln:
                    errors.append(f"{t.get('id')} line missing {lk}")
            if ln.get("type") not in LINE_TYPES:
                errors.append(f"{t.get('id')} bad line type")
            val = ln.get("default_line")
            if val is not None and not isinstance(val, (int, float)):
                errors.append(f"{t.get('id')} default_line not number or null")
        for arrk in ("inputs_needed", "stakes_suggested", "tags"):
            if not isinstance(t.get(arrk), list) or not t.get(arrk):
                errors.append(f"{t.get('id')} bad {arrk}")
        if EMOJI_RE.search(json.dumps(t, ensure_ascii=False)):
            errors.append(f"{t.get('id')} contains emoji")
    print(f"parsed {CATALOG}")
    print(f"templates: {len(templates)}")
    print(f"unique ids: {len(set(ids))}")
    print("categories:", dict(Counter(t["category"] for t in templates)))
    if errors:
        print("VALIDATION FAILED")
        for e in errors:
            print(" -", e)
        return 1
    print("VALIDATION OK")
    return 0

if __name__ == "__main__":
    sys.exit(main())
