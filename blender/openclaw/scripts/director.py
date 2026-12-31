#!/usr/bin/env python3
"""Director helpers: validate episode JSON against the Blender pipeline schema.

Usage:
    python3 director.py validate ../../episodes/ep01.json
    python3 director.py summary  ../../episodes/ep01.json
"""
import argparse, json, sys
from pathlib import Path

SPEAKERS = {"Viv", "Bob", "Mike"}
CAMERAS = {"wide", "medium_bob", "medium_viv", "medium_viv_mike",
           "close_mike", "close_viv", "close_bob", "two_shot"}
REQUIRED = {"speaker", "line", "thought", "camera", "duration", "positions", "actions"}


def validate(path: Path) -> list[str]:
    errors = []
    try:
        ep = json.loads(path.read_text())
    except Exception as e:
        return [f"invalid JSON: {e}"]
    beats = ep.get("beats")
    if not isinstance(beats, list) or not beats:
        return ["beats must be a non-empty list"]
    for i, b in enumerate(beats):
        missing = REQUIRED - b.keys()
        if missing:
            errors.append(f"beat {i}: missing {sorted(missing)}")
            continue
        if b["speaker"] not in SPEAKERS:
            errors.append(f"beat {i}: unknown speaker {b['speaker']!r}")
        if b["camera"] not in CAMERAS:
            errors.append(f"beat {i}: unknown camera {b['camera']!r}")
        if not (isinstance(b["duration"], (int, float)) and 1 <= b["duration"] <= 15):
            errors.append(f"beat {i}: duration out of range {b['duration']!r}")
        for who in SPEAKERS:
            pos = b["positions"].get(who)
            if not (isinstance(pos, list) and len(pos) == 2
                    and all(isinstance(v, (int, float)) for v in pos)):
                errors.append(f"beat {i}: bad position for {who}: {pos!r}")
        if not b["line"].strip() or not b["thought"].strip():
            errors.append(f"beat {i}: empty line/thought")
    return errors


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["validate", "summary"])
    ap.add_argument("episode")
    args = ap.parse_args()
    path = Path(args.episode)
    errors = validate(path)
    if errors:
        print("INVALID"); [print(" -", e) for e in errors]; sys.exit(1)
    ep = json.loads(path.read_text())
    total = sum(b["duration"] for b in ep["beats"])
    print(f"OK {path.name}: {len(ep['beats'])} beats, {total:.1f}s at {ep.get('fps', 12)} fps")
    if args.cmd == "summary":
        for b in ep["beats"]:
            print(f"  {b['speaker']}: {b['line']}")


if __name__ == "__main__":
    main()
