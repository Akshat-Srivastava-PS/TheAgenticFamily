#!/usr/bin/env bash
# 24/7 YouTube stream: renders the house scene headlessly and pushes RTMP.
# The stream key comes ONLY from the environment — never commit it.
set -euo pipefail

: "${YOUTUBE_STREAM_KEY:?Set YOUTUBE_STREAM_KEY in the environment (never in code)}"
APP_URL="${APP_URL:-http://localhost:8787}"
WIDTH="${STREAM_WIDTH:-1280}"; HEIGHT="${STREAM_HEIGHT:-720}"; FPS="${STREAM_FPS:-30}"
RTMP_URL="rtmp://a.rtmp.youtube.com/live2/${YOUTUBE_STREAM_KEY}"

# Virtual display for headless Chromium (install: xvfb, chromium, ffmpeg).
export DISPLAY="${DISPLAY:-:99}"
if ! xdpyinfo >/dev/null 2>&1; then
  Xvfb "$DISPLAY" -screen 0 "${WIDTH}x${HEIGHT}x24" &
  sleep 2
fi

chromium --no-sandbox --disable-dev-shm-usage --kiosk --autoplay-policy=no-user-gesture-required \
  --window-size="${WIDTH},${HEIGHT}" "${APP_URL}/?stream=1" &
CHROME_PID=$!
trap 'kill $CHROME_PID 2>/dev/null || true' EXIT
sleep 5

# Capture display + (optional) PulseAudio monitor for voices; encode H.264/AAC.
exec ffmpeg -hide_banner -loglevel warning \
  -f x11grab -framerate "$FPS" -video_size "${WIDTH}x${HEIGHT}" -i "$DISPLAY" \
  -f pulse -i default \
  -c:v libx264 -preset veryfast -b:v 2500k -maxrate 2500k -bufsize 5000k \
  -pix_fmt yuv420p -g $((FPS * 2)) -c:a aac -b:a 128k -ar 44100 \
  -f flv "$RTMP_URL"
