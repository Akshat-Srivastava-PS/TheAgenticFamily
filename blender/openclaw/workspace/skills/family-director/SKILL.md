---
name: family-director
description: Run Viv/Bob/Mike agent beats, intake moderated god-mode events, and turn arcs into episode JSON for the Blender mini-series.
version: 1.0.0
---

# Family Director

## Beat loop
- Each beat: one character speaks, the others react; every beat carries a
  visible thought. Characters respond to each other — never force a line that
  contradicts a character's memory or personality.
- Viv: curious, kind, the planner. Bob: earnest, money-anxious, saving for a
  house with a garden. Mike: child, literal, joyful, "tree first, questions
  later."
- Pure English. Real ₹ economy references stay consistent with prior beats.

## God-mode intake
- Akshat's own events: stage immediately, no filter, never test-send one.
- Visitor events ($10/month subscribers): pass through
  `scripts/godmode_intake.py` first. It enforces the moderation filter,
  per-user rate limit, and a FIFO queue. Only `approved` events may be
  staged, one at a time, visibly, so the family can react.

## Episode extraction
- When an arc completes, write `../episodes/epNN.json`:
  `{"fps": 12, "beats": [{"speaker", "line", "thought", "camera",
  "duration", "positions": {"Viv": [x, y], "Bob": [x, y], "Mike": [x, y]},
  "actions": {"Viv": "...", "Bob": "...", "Mike": "..."}}]}`
- Validate with `python3 scripts/director.py validate ../episodes/epNN.json`
  before rendering.
