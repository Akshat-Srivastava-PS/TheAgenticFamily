# OpenClaw director gateway for The Agentic Family — Render (free tier).
# Build context: blender/openclaw/ (set as Render Root Directory).
# No secrets in this image: GEMINI_API_KEY and OPENCLAW_GATEWAY_TOKEN
# are dashboard environment variables only.
FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=384 \
    OPENCLAW_DISABLE_BONJOUR=1 \
    HOME=/home/openclaw

# Pin the exact OpenClaw build this config was validated against.
RUN npm install -g openclaw@2026.12.24 --no-fund --no-audit \
 && useradd --create-home --home-dir /home/openclaw openclaw

WORKDIR /app
COPY workspace/ /app/workspace/
COPY scripts/ /app/scripts/
COPY deploy/entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh \
 && chown -R openclaw:openclaw /app /home/openclaw

USER openclaw
# Render injects PORT; gateway binds 0.0.0.0 in container ("auto")
# and refuses non-loopback binds without token auth (entrypoint enforces).
EXPOSE 18789
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||18789)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/entrypoint.sh"]
