"""Assemble the voiced cut: stretch each beat to fit its spoken line.

Natural-rate lines run 5-7s against 3.5-4.5s beats; squeezing them with
atempo 1.4-1.75x sounds rushed. Instead each beat's rendered frames are
held proportionally longer so the voice speaks at a natural pace and the
caption/thought stays up for the whole line. Title/end cards stay 2s.

Usage: .venv-tts/bin/python assemble_voiced.py episodes/ep01.json ep01
Outputs: output/<name>_voiced.json, output/<name>_voiced.mp4 (+ stills)
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile

import make_voices as mv

EP_PATH, NAME = sys.argv[1], sys.argv[2]
ep = json.load(open(EP_PATH))
FPS = ep.get("fps", 10)
RAW = f"output/{NAME}_frames"
STRETCHED = f"output/{NAME}_stretched"
CAPTIONED = f"output/{NAME}_voiced_captioned"

# 1. Synthesize every line at casting rate, measure, size the beat to it.
beat_frames = []
frame_cursor = 1
for beat in ep["beats"]:
    n = int(beat["duration"] * FPS)
    beat_frames.append(list(range(frame_cursor, frame_cursor + n)))
    frame_cursor += n

with tempfile.TemporaryDirectory() as tmp:
    new_beats = []
    for i, beat in enumerate(ep["beats"]):
        cast = mv.CASTING[beat["speaker"]]
        mp3 = os.path.join(tmp, f"beat{i}.mp3")
        asyncio.run(mv.synth(beat["line"], cast, mp3))
        dur = mv.duration(mp3)
        new_dur = round((dur + 0.6) * FPS) / FPS  # line + breathing room
        print(f"beat {i} {beat['speaker']} voice={dur:.2f}s "
              f"beat {beat['duration']}s -> {new_dur:.1f}s")
        new_beats.append({**beat, "duration": new_dur})

voiced = {**ep, "beats": new_beats}
voiced_path = f"output/{NAME}_voiced.json"
json.dump(voiced, open(voiced_path, "w"), indent=2)
total = 2.0 + sum(b["duration"] for b in new_beats) + 2.0
print(f"voiced episode total {total:.1f}s (was "
      f"{2.0 + sum(b['duration'] for b in ep['beats']) + 2.0:.1f}s)")

# 2. Stretch frames per beat (nearest-frame hold).
for d in (STRETCHED, CAPTIONED):
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
out_idx = 1
for beat, frames in zip(new_beats, beat_frames):
    new_n = int(beat["duration"] * FPS)
    for i in range(new_n):
        src = frames[min(len(frames) - 1, int(i * len(frames) / new_n))]
        shutil.copy(f"{RAW}/frame_{src:04d}.png",
                    f"{STRETCHED}/frame_{out_idx:04d}.png")
        out_idx += 1
print(f"stretched frames={out_idx - 1}")

# 3. Captions/thoughts over stretched frames, voices synced to new beats.
subprocess.check_call([sys.executable, "caption_pass.py", voiced_path,
                       STRETCHED, CAPTIONED])
subprocess.check_call([sys.executable, "make_voices.py", voiced_path,
                       f"output/{NAME}_voices.wav"])

# 4. Mux at 1280x720.
subprocess.check_call([
    "ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS),
    "-i", f"{CAPTIONED}/frame_%04d.png",
    "-i", f"output/{NAME}_voices.wav",
    "-vf", "scale=1280:720:flags=lanczos,hqdn3d=2:1.5:4:3",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19",
    "-preset", "medium", "-c:a", "aac", "-shortest",
    f"output/{NAME}_voiced.mp4"])
print(f"VOICED_DONE output/{NAME}_voiced.mp4")
