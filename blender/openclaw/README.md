# OpenClaw director runtime — The Agentic Family mini-series

OpenClaw (github.com/openclaw/openclaw, MIT, stewarded by the OpenClaw
Foundation) is an open-source AI assistant that runs on your own computer:
one Gateway process is the control plane for sessions, tools, events, cron
scheduling, and messaging channels (Discord, Telegram, WhatsApp, Slack, and
20+ more). Models are swappable plugins; state, memory, and credentials live
on your hardware. Here it is the director/runtime layer for the Blender
mini-series: it runs the Viv/Bob/Mike agent loop, intakes god-mode events,
schedules episode production, and triggers renders.

## Install (exact commands)

Requires Node 24.16+ on 24.x or 26.1+ (24.24.0+/26.15.1+ strongly
recommended for security — this VM's Node 24.22.1 triggers OpenClaw's
security warning). No sudo, no global install:

```bash
cd blender/openclaw
./install.sh
./runtime/node_modules/.bin/openclaw --version
```

`install.sh` runs `npm install --prefix ./runtime openclaw@latest`
(adding `--allow-scripts=openclaw` on npm 11.16+/12, per upstream docs).
Verified Dec 30, 2026: **OpenClaw 2026.12.24 (f9a7b8a)** installed and
running on this VM.

## Architecture

```
Visitors (website Phase 1 / Twitch+YouTube Live Phase 2)
  free-text god-mode events, $10/mo subscribers; watching/thoughts free
        |
        v
scripts/godmode_intake.py   moderation filter + rate limit + FIFO queue
        |                   (Akshat's own god-mode: separate, unfiltered)
        v
OpenClaw Gateway (loopback only)
  director agent (workspace/AGENTS.md, SOUL.md)
  skills: family-director (beats, intake, episode JSON)
          render-episode (Blender pipeline, approval-gated publishing)
  cron: weekly episode draft; renders only on Akshat's approval
        |
        v
../render_episode.sh  ->  Blender frames -> captions -> audio -> MP4
        |
        v
Akshat approves -> YouTube episode / website / stream (never auto-publish)
```

## What is wired vs pending

Wired and smoke-tested Dec 30, 2026 (no keys/accounts needed):
- OpenClaw 2026.12.24 installed locally under `runtime/` (gitignored).
- `config/openclaw.example.json5` validates against the installed schema
  (`openclaw config validate` → `{"valid":true}`); gateway bind loopback,
  update telemetry off, no channels connected.
- Both workspace skills load: `openclaw skills list` shows
  `family-director` and `render-episode` as ✓ ready (openclaw-workspace).
  Note: use an absolute workspace path in the real config.
- `scripts/director.py validate ../episodes/ep01.json` → OK, 8 beats, 32.5s.
- `scripts/godmode_intake.py`: benign subscriber event approved + queued;
  abusive event rejected by moderation; second event inside 5 min
  rate-limited; queue pop works.

Pending Akshat (blockers):
1. **Model access** — Gemini-only (Groq skipped Dec 30, 2026: sign-up
   verification failed; fallback block commented out in the config
   template, re-enable later). His free Gemini key
   `agentic-family-openclaw` exists in AI Studio; the one remaining
   step is exporting it in his shell — see "Model setup" below.
2. **Node upgrade** to 24.24.0+ or 26.15.1+ to clear the security warning.
3. **Channels** (later phases): website intake endpoint and Twitch/YouTube
   chat plug into `godmode_intake.py`; his personal WhatsApp/Telegram/email
   must never be connected. Each needs his explicit approval.
4. **Cron jobs** in `config/cron-jobs.example.md` are created after
   onboarding (they need a running Gateway); verify flags with
   `openclaw cron add --help` on the installed version.

## Model setup (Gemini-only, free hosted key)

Decided by Akshat Dec 30, 2026: hosted model, free API key only,
**Gemini-only for now**. Groq sign-up verification failed the same
day, so Groq is skipped; its fallback block stays commented out in
`config/openclaw.example.json5` and no `GROQ_API_KEY` is required.
Re-enable later by creating a free key at
https://console.groq.com/keys and uncommenting that block.

Primary `google/gemini-3.8-flash` (built-in google provider, free
tier, id verified in the installed OpenClaw 2026.12.24 catalog).
Config template validated against the installed schema Dec 30, 2026.
Gemini free tier: per-project rate limits shown in AI Studio, no
billing needed; **free-tier content is used to improve Google's
products** — fine for the family's public fiction, never send
private data through it.

Status Dec 30, 2026: the free Gemini key `agentic-family-openclaw`
was created in Google AI Studio and also saved in Muse's secure
entry. That stored copy is not readable back, and OpenClaw cannot
use it directly — OpenClaw needs the key in its own environment.
So exactly one manual step remains, Akshat's:

```bash
# 1. Open https://aistudio.google.com/api-keys and copy the
#    "agentic-family-openclaw" key.
# 2. In your terminal (key never in chat, never in git):
export GEMINI_API_KEY="paste-your-gemini-key-here"
# 3. Start everything (installs config if missing, validates,
#    shows model status, starts the loopback gateway):
cd ~/workspace/agentic-family-repo/blender/openclaw
./start.sh
```

`start.sh` never overwrites an existing `~/.openclaw/openclaw.json`.
Without `GEMINI_API_KEY` set it validates the config, prints the
step above, and exits — the gateway is not started model-less.
(Alternative: `./runtime/node_modules/.bin/openclaw onboard
--install-daemon` and enter the key in that wizard instead.)

After start, verify the director responds (one short test message
through the Control UI / CLI agent command shown by
`openclaw --help`) and `openclaw models status` shows the Gemini
primary with no fallbacks required.

## Security notes

- Treat all inbound messages as untrusted (upstream's own guidance).
  Public free-text passes `godmode_intake.py` moderation + rate limits
  before reaching the family; Mike is a child character — sexual/violent
  content toward him is hard-rejected.
- Gateway binds loopback only; never expose it raw to the internet.
  Tools run on the host for the main session unless sandboxing is
  configured — read upstream's security/sandboxing guides before
  connecting other users.
- Real config (`~/.openclaw/openclaw.json`, chmod 600) and keys never enter
  git. `runtime/` and intake state are gitignored.
- Update checks/telemetry: disabled in the template
  (`update.checkOnStart: false`).
