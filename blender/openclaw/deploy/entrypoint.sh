#!/usr/bin/env bash
# Hosted entrypoint: generate config from env, validate, run gateway.
# Required env (Render dashboard, never git/chat):
#   GEMINI_API_KEY          free Google AI Studio key
#   OPENCLAW_GATEWAY_TOKEN  long random token (>=32 chars)
# Optional: PORT (Render injects), RENDER_EXTERNAL_URL (Render injects)
set -euo pipefail

fail() { echo "ERROR: $1" >&2; exit 1; }
[ -n "${GEMINI_API_KEY:-}" ] || fail "GEMINI_API_KEY env var is not set. Add it in the Render dashboard (Environment tab) — never in git or chat."
[ -n "${OPENCLAW_GATEWAY_TOKEN:-}" ] || fail "OPENCLAW_GATEWAY_TOKEN env var is not set. Generate a long random token and add it in the Render dashboard."
[ "${#OPENCLAW_GATEWAY_TOKEN}" -ge 32 ] || fail "OPENCLAW_GATEWAY_TOKEN is too short; use at least 32 characters."

PORT="${PORT:-18789}"
export OPENCLAW_GATEWAY_PORT="$PORT"
mkdir -p "$HOME/.openclaw"
chmod go-w "$HOME/.openclaw" "$HOME" 2>/dev/null || true

# publicOrigin only when the host tells us our public URL (Render does).
PUBLIC_ORIGIN_LINE=""
if [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  PUBLIC_ORIGIN_LINE="publicOrigin: \"$RENDER_EXTERNAL_URL\", controlUi: { allowedOrigins: [\"$RENDER_EXTERNAL_URL\"] },"
fi

cat > "$HOME/.openclaw/openclaw.json" <<EOF
{
  update: { checkOnStart: false },
  discovery: { mdns: { mode: "off" } },
  gateway: {
    mode: "local",
    bind: "auto",
    port: $PORT,
    $PUBLIC_ORIGIN_LINE
    auth: {
      mode: "token",
      rateLimit: { maxAttempts: 10, windowMs: 60000, lockoutMs: 300000, exemptLoopback: true },
    },
    tailscale: { mode: "off" },
  },
  secrets: { providers: { default: { source: "env" } } },
  agents: {
    defaults: {
      workspace: "/app/workspace",
      model: { primary: "google/gemini-3.8-flash" },
    },
    entries: { director: { workspace: "/app/workspace" } },
  },
  channels: {},
  cron: { enabled: true },
}
EOF
chmod 600 "$HOME/.openclaw/openclaw.json"

openclaw --version
openclaw config validate
timeout 20 openclaw models status || true
echo "Starting OpenClaw gateway on port $PORT (token auth required)."
exec openclaw gateway run --bind auto --auth token --port "$PORT"
