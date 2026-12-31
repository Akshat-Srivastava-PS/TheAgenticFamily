#!/usr/bin/env bash
# Start the OpenClaw director gateway (Gemini-only, free tier).
#
# The ONE step only Akshat can do first: give OpenClaw the Gemini key.
# Copy the "agentic-family-openclaw" key from Google AI Studio
# (https://aistudio.google.com/api-keys) and export it in THIS shell:
#
#   export GEMINI_API_KEY="paste-your-gemini-key-here"
#
# Never paste the key in chat or commit it to git. Then run:
#
#   cd ~/workspace/agentic-family-repo/blender/openclaw
#   ./start.sh
#
# This script: installs the config to ~/.openclaw/openclaw.json if
# missing (never overwrites an existing one), validates it, shows
# model status, and starts the loopback-only gateway.
set -euo pipefail
cd "$(dirname "$0")"

# Locate the openclaw binary: repo-local runtime first, then the
# staging install used on this VM, then PATH.
if [ -x ./runtime/node_modules/.bin/openclaw ]; then
  OPENCLAW=./runtime/node_modules/.bin/openclaw
elif [ -x "$HOME/workspace/blender-mini-series/openclaw/runtime/node_modules/.bin/openclaw" ]; then
  OPENCLAW="$HOME/workspace/blender-mini-series/openclaw/runtime/node_modules/.bin/openclaw"
elif command -v openclaw >/dev/null 2>&1; then
  OPENCLAW=openclaw
else
  echo "OpenClaw not found. Install it first: ./install.sh" >&2
  exit 1
fi
echo "Using: $OPENCLAW"
"$OPENCLAW" --version

# Install config if missing; never overwrite an existing real config.
mkdir -p "$HOME/.openclaw"
if [ ! -f "$HOME/.openclaw/openclaw.json" ]; then
  # Rewrite ~ to the real home dir: OpenClaw wants absolute paths.
  sed "s|~/workspace|$HOME/workspace|g" \
    config/openclaw.example.json5 > "$HOME/.openclaw/openclaw.json"
  chmod 600 "$HOME/.openclaw/openclaw.json"
  echo "Installed config: $HOME/.openclaw/openclaw.json (chmod 600)"
else
  echo "Config already exists, leaving it untouched: $HOME/.openclaw/openclaw.json"
fi

"$OPENCLAW" config validate

if [ -z "${GEMINI_API_KEY:-}" ]; then
  echo "" >&2
  echo "GEMINI_API_KEY is not set in this shell — the director cannot" >&2
  echo "call the model yet. Akshat's one step:" >&2
  echo "  1. Open https://aistudio.google.com/api-keys and copy the" >&2
  echo "     \"agentic-family-openclaw\" key." >&2
  echo "  2. In this terminal run:" >&2
  echo "       export GEMINI_API_KEY=\"paste-your-gemini-key-here\"" >&2
  echo "  3. Re-run: ./start.sh" >&2
  echo "Never paste the key in chat or git." >&2
  exit 1
fi

"$OPENCLAW" models status
echo "Starting gateway (loopback only). Ctrl+C to stop."
exec "$OPENCLAW" gateway start
