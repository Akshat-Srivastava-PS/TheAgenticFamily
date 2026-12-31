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
1. **Model access.** The director agent needs a model provider. Run
   `./runtime/node_modules/.bin/openclaw onboard --install-daemon` and
   enter the API key/OAuth only in that wizard (secure entry) — never in
   chat, never in git. A local model is also supported by OpenClaw.
2. **Node upgrade** to 24.24.0+ or 26.15.1+ to clear the security warning.
3. **Channels** (later phases): website intake endpoint and Twitch/YouTube
   chat plug into `godmode_intake.py`; his personal WhatsApp/Telegram/email
   must never be connected. Each needs his explicit approval.
4. **Cron jobs** in `config/cron-jobs.example.md` are created after
   onboarding (they need a running Gateway); verify flags with
   `openclaw cron add --help` on the installed version.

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
