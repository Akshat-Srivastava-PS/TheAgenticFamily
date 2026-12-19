# 24/7 YouTube streaming

`stream.sh` renders the house scene headlessly and pushes it to YouTube Live
over RTMP with ffmpeg (H.264/AAC, 720p30 default).

## Prerequisites

- A YouTube channel with live streaming enabled (phone verification + up to
  24-hour wait for first-time streamers).
- Packages: `ffmpeg`, `chromium`, `xvfb`, `pulseaudio` (for voice audio).
- The app running and reachable at `APP_URL` (default `http://localhost:8787`).

## Run

```bash
export YOUTUBE_STREAM_KEY="…"   # from YouTube Studio; env only, never commit
export APP_URL="https://your-deployment.example"
./stream/stream.sh
```

Start with an **unlisted** test stream for 24–48 hours to check stability,
then go public. Run under systemd or another supervisor with auto-restart so
the stream recovers from interruptions:

```ini
# /etc/systemd/system/agentic-family-stream.service
[Unit]
Description=The Agentic Family 24/7 stream
After=network-online.target

[Service]
EnvironmentFile=/etc/agentic-family-stream.env
ExecStart=/opt/agentic-family/stream/stream.sh
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

Keep the env file readable only by the service user (`chmod 600`).
