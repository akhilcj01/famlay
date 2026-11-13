#!/usr/bin/env python3
"""Validate research/ai-eval-set.json (R6). Exit 0 only if every check passes."""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PATH = ROOT / "ai-eval-set.json"

CATEGORIES = {
    "sports",
    "video_games",
    "board_games",
    "eating",
    "chores",
    "fitness",
    "dares",
    "other",
}
BEHAVIORS = {"create", "clarify", "refuse"}
MARKET_TYPES = {"moneyline", "over_under", "spread", "prop", "yes_no", "multi_way"}
KINDS = {"moneyline", "total", "prop", "winner"}
KIND_FOR = {
    "moneyline": "moneyline",
    "over_under": "total",
    "spread": "moneyline",
    "prop": "prop",
    "yes_no": "prop",
    "multi_way": "winner",
}
ID_RE = re.compile(r"^eval-\d{3}$")
EMOJI_RE = re.compile(
    "["
    "\U0001F300-\U0001F6FF"
    "\U0001F700-\U0001F77F"
    "\U0001F780-\U0001F7FF"
    "\U0001F800-\U0001F8FF"
    "\U0001F900-\U0001F9FF"
    "\U0001FA00-\U0001FA6F"
    "\U0001FA70-\U0001FAFF"
    "\u2600-\u26FF"
    "\u2700-\u27BF"
    "]+"
)

REQUIRED_TOP = {"version", "updated", "count", "context", "kind_map", "cases"}
REQUIRED_CASE = {"id", "prompt", "category", "expected_behavior", "expected_parse", "clarify_question", "refuse_reason", "notes", "tags"}
REQUIRED_MARKET = {"label", "market_type", "kind", "line", "unit", "sides"}


def fail(msg: str, errors: list[str]) -> None:
    errors.append(msg)


def check_emoji(label: str, s: str, errors: list[str]) -> None:
    if isinstance(s, str) and EMOJI_RE.search(s):
        fail(f"{label}: contains emoji", errors)


def check_side(cid: str, i: int, j: int, side: dict, errors: list[str]) -> None:
    if not isinstance(side, dict):
        fail(f"{cid} market {i} side {j}: not an object", errors)
        return
    if "label" not in side or not str(side["label"]).strip():
        fail(f"{cid} market {i} side {j}: missing label", errors)
    check_emoji(f"{cid} market {i} side {j} label", side.get("label", ""), errors)
    lo, hi = side.get("prob_min"), side.get("prob_max")
    if not isinstance(lo, (int, float)) or not isinstance(hi, (int, float)):
        fail(f"{cid} market {i} side {j}: prob_min/prob_max must be numbers", errors)
        return
    if not (0 < lo <= hi < 1):
        fail(f"{cid} market {i} side {j}: need 0 < prob_min <= prob_max < 1 (got {lo}, {hi})", errors)


def check_market(cid: str, i: int, m: dict, behavior: str, errors: list[str]) -> None:
    if not isinstance(m, dict):
        fail(f"{cid} market {i}: not an object", errors)
        return
    missing = REQUIRED_MARKET - m.keys()
    if missing:
        fail(f"{cid} market {i}: missing {sorted(missing)}", errors)
    mt = m.get("market_type")
    kind = m.get("kind")
    if mt not in MARKET_TYPES:
        fail(f"{cid} market {i}: bad market_type {mt!r}", errors)
    elif kind != KIND_FOR.get(mt):
        fail(f"{cid} market {i}: kind {kind!r} does not map from market_type {mt!r} (expected {KIND_FOR.get(mt)})", errors)
    if kind not in KINDS:
        fail(f"{cid} market {i}: bad kind {kind!r}", errors)
    line = m.get("line")
    if line is not None and not isinstance(line, (int, float)):
        fail(f"{cid} market {i}: line must be number or null", errors)
    optional = m.get("optional") is True
    if "optional" in m and m.get("optional") not in (True, False):
        fail(f"{cid} market {i}: optional must be a boolean", errors)
    if "line_stated" in m and m.get("line_stated") not in (True, False):
        fail(f"{cid} market {i}: line_stated must be a boolean", errors)
    if "proposed_line" in m and m.get("proposed_line") is not None and not isinstance(m.get("proposed_line"), (int, float)):
        fail(f"{cid} market {i}: proposed_line must be a number or null", errors)
    if "line_on" in m and m.get("line_on") is not None and not str(m.get("line_on")).strip():
        fail(f"{cid} market {i}: line_on must be a non-empty string when set", errors)
    if mt == "over_under" and line is None and behavior == "create" and not optional:
        fail(f"{cid} market {i}: over_under on a create case needs a line (or optional=true with proposed_line)", errors)
    if optional and mt == "over_under" and line is None and m.get("proposed_line") is None:
        fail(f"{cid} market {i}: optional over_under with no line needs proposed_line", errors)
    if m.get("line_stated") is True and line is None:
        fail(f"{cid} market {i}: line_stated=true requires a line", errors)
    check_emoji(f"{cid} market {i} label", m.get("label", ""), errors)
    sides = m.get("sides")
    if not isinstance(sides, list):
        fail(f"{cid} market {i}: sides must be a list", errors)
        return
    if behavior == "create" and len(sides) < 2:
        fail(f"{cid} market {i}: create markets need at least 2 sides with ranges", errors)
    for j, s in enumerate(sides):
        check_side(cid, i, j, s, errors)


def check_case(c: dict, errors: list[str]) -> None:
    if not isinstance(c, dict):
        fail("case is not an object", errors)
        return
    missing = REQUIRED_CASE - c.keys()
    if missing:
        fail(f"{c.get('id', '?')}: missing {sorted(missing)}", errors)
    cid = c.get("id", "?")
    if not isinstance(cid, str) or not ID_RE.match(cid):
        fail(f"{cid}: id must match eval-NNN", errors)
    if not str(c.get("prompt", "")).strip():
        fail(f"{cid}: empty prompt", errors)
    if c.get("category") not in CATEGORIES:
        fail(f"{cid}: bad category {c.get('category')!r}", errors)
    beh = c.get("expected_behavior")
    if beh not in BEHAVIORS:
        fail(f"{cid}: bad expected_behavior {beh!r}", errors)
    if not isinstance(c.get("tags"), list) or not all(isinstance(t, str) and t for t in c["tags"]):
        fail(f"{cid}: tags must be a list of strings", errors)
    for key in ("prompt", "notes", "clarify_question", "refuse_reason"):
        check_emoji(f"{cid} {key}", c.get(key) or "", errors)

    parse = c.get("expected_parse")
    if beh == "refuse":
        if parse is not None:
            fail(f"{cid}: refuse cases must have expected_parse=null", errors)
        if not str(c.get("refuse_reason") or "").strip():
            fail(f"{cid}: refuse cases need refuse_reason", errors)
        if c.get("clarify_question") is not None:
            fail(f"{cid}: refuse cases should set clarify_question=null", errors)
        return
    if c.get("refuse_reason") is not None:
        fail(f"{cid}: non-refuse cases should set refuse_reason=null", errors)
    if not isinstance(parse, dict):
        fail(f"{cid}: expected_parse must be an object", errors)
        return
    parts = parse.get("participants")
    markets = parse.get("markets")
    if not isinstance(parts, list) or not all(isinstance(p, str) for p in parts):
        fail(f"{cid}: participants must be a list of strings", errors)
    else:
        for p in parts:
            check_emoji(f"{cid} participant", p, errors)
    if not isinstance(markets, list):
        fail(f"{cid}: markets must be a list", errors)
        return
    if beh == "create":
        if not parts:
            fail(f"{cid}: create cases need at least one participant", errors)
        if not markets:
            fail(f"{cid}: create cases need at least one market", errors)
        if c.get("clarify_question") is not None:
            fail(f"{cid}: create cases should set clarify_question=null", errors)
    if beh == "clarify":
        if not str(c.get("clarify_question") or "").strip():
            fail(f"{cid}: clarify cases need clarify_question", errors)
    for i, m in enumerate(markets):
        check_market(cid, i, m, beh, errors)


def main() -> int:
    if not PATH.exists():
        print(f"MISSING {PATH}", file=sys.stderr)
        return 1
    raw = PATH.read_text()
    errors: list[str] = []
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        print(f"INVALID JSON: {e}", file=sys.stderr)
        return 1
    if not isinstance(data, dict):
        print("root must be an object", file=sys.stderr)
        return 1
    missing = REQUIRED_TOP - data.keys()
    if missing:
        errors.append(f"root missing {sorted(missing)}")
    if data.get("kind_map") != KIND_FOR:
        errors.append("kind_map does not match the Product-to-schema map")
    ctx = data.get("context") or {}
    if ctx.get("me") != "Akhil" or "friends" not in ctx:
        errors.append("context must set me=Akhil and a friends list")
    if ctx.get("default_stake") != "POINTS":
        errors.append("context.default_stake must be POINTS (bragging rights)")
    cases = data.get("cases")
    if not isinstance(cases, list):
        print("cases must be a list", file=sys.stderr)
        return 1
    if data.get("count") != len(cases):
        errors.append(f"count {data.get('count')} != len(cases) {len(cases)}")
    if len(cases) < 60:
        errors.append(f"need at least 60 cases, got {len(cases)}")
    ids = [c.get("id") for c in cases if isinstance(c, dict)]
    if len(ids) != len(set(ids)):
        errors.append(f"duplicate ids: {[i for i, n in Counter(ids).items() if n > 1]}")
    for c in cases:
        check_case(c, errors)
    beh = Counter(c.get("expected_behavior") for c in cases if isinstance(c, dict))
    if beh.get("refuse", 0) < 6 or beh.get("refuse", 0) > 10:
        errors.append(f"refuse count should be 6-8 (allowing 6-10), got {beh.get('refuse', 0)}")
    if beh.get("clarify", 0) < 5:
        errors.append(f"need several clarify cases, got {beh.get('clarify', 0)}")
    if EMOJI_RE.search(raw):
        errors.append("file contains emoji")

    if errors:
        print(f"VALIDATION FAILED ({len(errors)}):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    print(
        f"VALIDATION OK  {len(cases)}/{len(cases)} unique  "
        f"create={beh['create']} clarify={beh['clarify']} refuse={beh['refuse']}  {PATH}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
