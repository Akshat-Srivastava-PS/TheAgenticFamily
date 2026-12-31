#!/usr/bin/env bash
# Render one episode end to end: Blender frames -> captions -> MP4.
# Usage: ./render_episode.sh episodes/ep01.json ep01
set -euo pipefail
cd "$(dirname "$0")"
EP_JSON="${1:-episodes/ep01.json}"
NAME="${2:-ep01}"
BLENDER="${BLENDER:-./blender-dist/blender}"
mkdir -p "output/${NAME}_frames" "output/${NAME}_captioned" stills

# Render in 3 parallel chunks (software GL on this VM is slow per frame).
TOTAL=$(python3 -c "import json;ep=json.load(open('$EP_JSON'));print(int(sum(b['duration'] for b in ep['beats'])*ep.get('fps',12)))")
NCHUNK="${CHUNKS:-1}"; CHUNK=$(( (TOTAL + NCHUNK - 1) / NCHUNK ))
export RENDER_SAMPLES="${RENDER_SAMPLES:-2}"
for i in $(seq 0 $((NCHUNK-1))); do
  START=$(( i * CHUNK + 1 )); END=$(( (i + 1) * CHUNK )); [ "$END" -gt "$TOTAL" ] && END=$TOTAL
  FRAME_START=$START FRAME_END=$END "$BLENDER" -b --python build_episode.py -- \
    "$EP_JSON" "output/${NAME}_frames" > "output/${NAME}_render_$i.log" 2>&1 &
done
wait
ls "output/${NAME}_frames"/*.png | wc -l
python3 caption_pass.py "$EP_JSON" "output/${NAME}_frames" "output/${NAME}_captioned"

FPS=$(python3 -c "import json;print(json.load(open('$EP_JSON')).get('fps',12))")
NFRAMES=$(ls "output/${NAME}_captioned" | wc -l)
SECONDS=$(python3 -c "print($NFRAMES/$FPS)")
python3 make_audio.py "$SECONDS" "output/${NAME}_audio.wav"

ffmpeg -y -loglevel error -framerate "$FPS" -i "output/${NAME}_captioned/frame_%04d.png" \
  -i "output/${NAME}_audio.wav" -c:v libx264 -pix_fmt yuv420p -crf 19 -preset medium \
  -c:a aac -shortest "output/${NAME}.mp4"

# stills for review: title, three beats, end
python3 - "$NAME" "$FPS" <<'PY'
import json, shutil, sys, os
name, fps = sys.argv[1], int(sys.argv[2])
ep = json.load(open(f"episodes/{name}.json")) if os.path.exists(f"episodes/{name}.json") else None
src = f"output/{name}_captioned"
total = len(os.listdir(src))
picks = {"title": fps, "beat1": 2*fps + fps*2, "beat_mid": total//2,
         "beat_last": total - 2*fps - fps, "end": total - fps//2}
for label, idx in picks.items():
    idx = max(1, min(total, idx))
    shutil.copy(f"{src}/frame_{idx:04d}.png", f"stills/{name}_{label}.png")
print("stills written")
PY
echo "DONE output/${NAME}.mp4"
ffprobe -v error -show_entries format=duration -show_entries stream=width,height,r_frame_rate \
  -of default=noprint_wrappers=1 "output/${NAME}.mp4"
