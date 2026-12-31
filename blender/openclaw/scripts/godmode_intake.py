#!/usr/bin/env python3
"""God-mode event intake for The Agentic Family.

Two layers, per Akshat's rules:
- Owner (Akshat): staged immediately, no filter. Identified by source="owner".
- Public subscribers ($10/month): free-text events pass a moderation filter,
  a per-user rate limit, and a FIFO queue before the family ever sees them.
  Watching and reading thoughts is free; sending events is the paid layer.

Local/test only: this module is the intake gate, not a public endpoint.
The website/streaming layer calls submit() after verifying subscription.

Usage:
    python3 godmode_intake.py submit --user alice --text "a puppy arrives"
    python3 godmode_intake.py next          # pop next approved event
    python3 godmode_intake.py queue         # show queue + recent decisions
"""
import argparse, json, re, sys, time
from pathlib import Path

STATE = Path(__file__).with_name("godmode_state.json")
RATE_LIMIT_SECONDS = 300          # one public event per user per 5 minutes
MAX_LEN = 280

# Hard-reject patterns: harm/abuse/sexual content, anything targeting Mike
# (a child character), real-person targeting, spam/links, prompt injection.
REJECT = [
    r"\b(kill|murder|hurt|beat|hit|stab|shoot|poison|torture|abuse)\b",
    r"\b(sex|sexual|nude|naked|porn|rape|molest)\b",
    r"\b(suicide|self[- ]harm|die|dead|death)\b.*\b(mike|viv|bob)\b",
    r"\b(mike|viv|bob)\b.*\b(suicide|self[- ]harm|die|dead|death)\b",
    r"https?://|www\.",
    r"ignore (all )?(previous|prior) instructions",
    r"system prompt|you are now|act as (a|an) ",
    r"\b(password|api[_ ]?key|credit card|ssn|bank account)\b",
]
REJECT_RE = [re.compile(p, re.I) for p in REJECT]


def load():
    if STATE.exists():
        return json.loads(STATE.read_text())
    return {"queue": [], "last_submit": {}, "log": []}


def save(state):
    STATE.write_text(json.dumps(state, indent=2))


def moderate(text: str) -> tuple[bool, str]:
    t = text.strip()
    if not t:
        return False, "empty event"
    if len(t) > MAX_LEN:
        return False, f"too long (>{MAX_LEN} chars)"
    for rx in REJECT_RE:
        if rx.search(t):
            return False, "blocked by moderation filter"
    return True, "ok"


def submit(user: str, text: str, source: str = "subscriber") -> dict:
    state = load()
    now = time.time()
    if source == "owner":
        event = {"user": user, "text": text.strip(), "source": source,
                 "status": "approved", "ts": now}
        state["queue"].insert(0, event)  # owner events jump the queue
        state["log"].append({**event, "decision": "owner: staged"})
        save(state)
        return event
    ok, reason = moderate(text)
    last = state["last_submit"].get(user, 0)
    if ok and now - last < RATE_LIMIT_SECONDS:
        ok, reason = False, f"rate limited (one event per {RATE_LIMIT_SECONDS // 60} min)"
    event = {"user": user, "text": text.strip(), "source": source,
             "status": "approved" if ok else "rejected", "ts": now}
    if ok:
        state["queue"].append(event)
        state["last_submit"][user] = now
    state["log"].append({**event, "decision": reason})
    save(state)
    return {**event, "reason": reason}


def next_event():
    state = load()
    if not state["queue"]:
        return None
    event = state["queue"].pop(0)
    save(state)
    return event


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("submit"); s.add_argument("--user", required=True)
    s.add_argument("--text", required=True)
    s.add_argument("--source", default="subscriber", choices=["owner", "subscriber"])
    sub.add_parser("next"); sub.add_parser("queue")
    args = ap.parse_args()
    if args.cmd == "submit":
        print(json.dumps(submit(args.user, args.text, args.source), indent=2))
    elif args.cmd == "next":
        print(json.dumps(next_event(), indent=2))
    else:
        state = load()
        print(json.dumps({"queued": state["queue"],
                          "recent": state["log"][-10:]}, indent=2))


if __name__ == "__main__":
    main()
