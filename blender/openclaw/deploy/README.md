# Deploy the OpenClaw director on Render (free, phone-friendly)

Prepared Dec 30, 2026 at Akshat's approval. Purpose: paste the Gemini
key from a phone browser — no terminal. The gateway is token-protected;
never run it public and unauthenticated.

## Security model

- `GEMINI_API_KEY` and `OPENCLAW_GATEWAY_TOKEN` exist ONLY as Render
  dashboard environment variables. Never in git, chat, or this repo.
- Gateway auth mode `token` (token from `OPENCLAW_GATEWAY_TOKEN`,
  >=32 chars, enforced by `entrypoint.sh`), auth rate limiting on,
  mDNS discovery off, no messaging channels connected, Control UI
  origins pinned to the service's own Render URL.
- Container runs as a non-root user; config file is chmod 600.
- First Control UI connection from a new browser still needs device
  pairing approval on the host (Render Shell: `openclaw devices list`,
  then `openclaw devices approve <requestId>`).

## Create the service (phone steps)

1. Open https://dashboard.render.com and sign in.
2. New + → Web Service → connect GitHub repo
   `Akshat-Srivastava-PS/TheAgenticFamily`.
3. Name: `agentic-family-openclaw`. Runtime: Docker.
   Root Directory: `blender/openclaw`.
   Dockerfile Path: `./deploy/Dockerfile`. Instance type: Free.
4. Environment variables:
   - `GEMINI_API_KEY` — copy the `agentic-family-openclaw` key from
     https://aistudio.google.com/api-keys and paste it here.
   - `OPENCLAW_GATEWAY_TOKEN` — a long random token (>=32 chars)
     from a password manager.
5. Health Check Path: `/healthz`. Create Web Service.
6. Verify: open `https://agentic-family-openclaw.onrender.com/healthz`
   (name may differ if taken) — expect OK. Opening the root URL must
   ask for the gateway token; unauthenticated access must not work.

## Honest limits (free tier)

- Free web services sleep after inactivity and cold-start slowly;
  OpenClaw startup measured locally at ~35s+ and ~570-620 MB RSS on
  this VM, so Render free (512 MB) may OOM or restart-loop. If it
  does, that is a resource limit, not a config error — options are a
  paid instance (Akshat's call only) or running locally.
- Filesystem is ephemeral: sessions/state reset on restart/redeploy.
  No persistent disk on free tier. The director workspace ships in
  the image from git, so code/skills survive; runtime memory does not.
- Akshat's Render services were bandwidth-suspended until the
  Jan 1, 2027 reset; creation/deploys may be blocked until then.
- Gemini free tier: content is used to improve Google's products;
  fine for the family's public fiction, not private data.

## Files

- `Dockerfile` — Node 24, pinned `openclaw@2026.12.24`, non-root.
- `entrypoint.sh` — requires both env vars, generates + validates
  config, runs `openclaw gateway run --bind auto --auth token`.
- `render.yaml` — Blueprint reference (root `render.yaml` belongs to
  the Agentic Family web app; do not overwrite it).
