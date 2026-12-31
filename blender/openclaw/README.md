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
1. **Model access** — free hosted keys, steps below ("Model setup").
2. **Node upgrade** to 24.24.0+ or 26.15.1+ to clear the security warning.
3. **Channels** (later phases): website intake endpoint and Twitch/YouTube
   chat plug into `godmode_intake.py`; his personal WhatsApp/Telegram/email
   must never be connected. Each needs his explicit approval.
4. **Cron jobs** in `config/cron-jobs.example.md` are created after
   onboarding (they need a running Gateway); verify flags with
   `openclaw cron add --help` on the installed version.

## Model setup (free hosted keys — Gemini primary, Groq fallback)

Approved by Akshat Dec 30, 2026: hosted models, free API keys only.
Config template: `config/openclaw.example.json5` (validated against
OpenClaw 2026.12.24 schema, Dec 30, 2026). Primary
`google/gemini-3.8-flash` (built-in google provider, free tier);
fallbacks `groq/qwen/qwen3.8-27b` then `groq/openai/gpt-oss-120b`
(Groq free plan, custom OpenAI-compatible provider — this build's
catalog has no built-in groq provider). Model ids verified in the
installed catalog (Gemini) / Groq free-plan docs (Qwen, GPT-OSS);
free-tier availability can change — re-check in the consoles.

Free-tier limits (checked Dec 2026, providers can change them):
Gemini free tier has per-project rate limits shown in AI Studio, no
billing needed; **free-tier content is used to improve Google's
products** — fine for the family's public fiction, never send private
data through it. Groq free plan: ~100 requests/day and 200K
tokens/day per model, no card.

Akshat's steps (keys only in secure entry / your shell — never chat,
never git):

1. Free Gemini key: open https://aistudio.google.com/apikey , sign in,
   "Create API key". No billing account needed for the free tier.
2. Free Groq key: open https://console.groq.com/keys , sign in,
   "Create API Key". No card for the free plan.
3. Install config and set keys in your shell session:

```bash
mkdir -p ~/.openclaw
cp blender/openclaw/config/openclaw.example.json5 ~/.openclaw/openclaw.json
chmod 600 ~/.openclaw/openclaw.json
export GEMINI_API_KEY="paste-your-gemini-key-here"
export GROQ_API_KEY="paste-your-groq-key-here"
```

   (Or run `./runtime/node_modules/.bin/openclaw onboard
   --install-daemon` and enter keys in that wizard instead.)
4. Validate and start:

```bash
./runtime/node_modules/.bin/openclaw config validate
./runtime/node_modules/.bin/openclaw models status
./runtime/node_modules/.bin/openclaw gateway start
```

5. Verify the director responds (one short test message through the
   Control UI / CLI agent command shown by `openclaw --help`); confirm
   it answers as the family director and `models status` shows the
   Gemini primary with Groq fallbacks.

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
