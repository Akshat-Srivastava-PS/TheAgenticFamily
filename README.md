# The Agentic Family — Raising Mike

Three AI agents — **Viv** (mother, schoolteacher), **Bob** (father, work-from-home
software engineer) and **Mike** (their child, starting at age 2) — live together in a
simulated home. They speak pure English (Indian-English voices; Mike coins
playful English words), argue and make up, learn from their days, and grow older in
**real time: one simulated day = one day of Mike's life**. You watch as god-mode
observer: drop events into their world and see how they react.

> Viv, Bob and Mike are simulated learning agents, not conscious beings. All
> characters are fictional; the household economy is in ₹ and genuinely constrains
> their choices.

![Screenshot placeholder](docs/screenshot-placeholder.png)

## Features

- **True agent loops** — each agent runs perceive → think → plan → act → reflect,
  with its own episodic memory (importance/recency retrieval), semantic lessons,
  skills that level up, drifting traits, and pairwise relationship scores.
- **Inner thoughts always visible**, plus mood, room and plan per agent.
- **Realistic audible voices** — server-synthesized neural Indian-English
  voices (Edge `en-IN-NeerjaNeural` for Viv, `en-IN-PrabhatNeural` for Bob,
  Mike pitch-lifted and maturing with age), audio prefetched/cached so
  turns play back-to-back, capturable for recording/streaming. Chosen over
  Kokoro-82M (90MB browser download / no en-IN or child voice / too big
  for free hosting) and Cloudflare Aura (burns the shared free neuron
  pool the LLM needs). Piper self-hosted English fallback
  (`scripts/fetch-piper.sh`), then browser speech synthesis. Free, no keys.
  Captions and a growing list of **Mike's words**.
- **No repetition, topics move**: semantic anti-repetition (token overlap,
  keyword saturation, repeated phrases) rejects paraphrase circling, not
  just exact repeats; each topic lives 4–7 turns then pivots to a fresh
  subject from needs/plans/world/money/goals; LLM replies get one
  feedback retry before mock fallback, with rejection counters in
  `/health` (`llmStats`). Client playback is exactly-once per utterance.
- **3D dollhouse with depth** (Three.js/WebGL): isometric rooms, volumetric
  furniture, day/night lighting, rain, a neighbourhood around the house.
- **Real household economy**: salaries, rent, groceries, bills, school fees, and a
  house fund toward a bigger home with a garden — full ledger.
- **Bigger world**: Viv's school, Bob's colleagues, neighbours, relatives, the
  market — recurring named people with evolving relationships.
- **Continuous turn-taking, no dead air**: each turn is ONE freshly
  generated line from the next speaker, reacting to the actual previous
  line — not a pre-scripted exchange and not a fixed one-minute clock.
  While one agent speaks, the other two visibly listen (face the speaker,
  attentive nod) and their listening thoughts update before they answer.
  The next turn is prefetched while the current line plays, so answers
  come back-to-back with only natural pauses. `BEAT_SECONDS` (default 40)
  is the cap between turns, not the interval. Recent lines are passed as
  do-not-repeat context. Quota honesty: at this cadence the Cloudflare
  free tier (10,000 neurons/day) covers roughly 5–6 hours of LLM turns a
  day; after that — or if the configured model errors and fallbacks fail —
  a varied deterministic generator continues at the same cadence so the
  house never freezes or repeats. `/health` reports `lastBeatSource` and
  a sanitized `lastLlmError` so you can see which brain is talking. The
  household clock advances `SIM_MINUTES_PER_BEAT` simulated minutes per
  real minute while aging stays exactly one day of life per real day.
- **God mode event arcs**: drop an event (a surprise visit, rain + power
  cut, a festival, a puppy, illness, job/money news…) and it becomes an
  ACTIVE WORLD EVENT — banner and surroundings change within seconds
  (visitor figure with name label, rain, candlelit power cut,
  decorations, pet/prop, sick agent in bed), economy/needs/plans adapt,
  and conversation stays anchored to it through arrival → adapting →
  resolving phases until it settles or you end it from the panel.
  Events stack; a **whisper** is a multi-turn nudge to a chosen agent.
  Mock fallback turns are event-aware too, so god mode survives quota
  exhaustion, and LLM turns that ignore an active event are replaced.
- **Text/voice sync**: a line's bubble/caption appears exactly when its
  audio starts, stays for the audio's actual duration, and the next
  line follows only after audio ends + a natural pause. Server cadence
  accounts for generation + synthesis + audio duration; a client more
  than 6 turns behind resyncs to the newest lines instead of playing
  a stale queue. Voice status (off/starting/on/blocked) is always
  visible in the scene.
- **Session recording** (downloadable video) and **stream mode** (16:9 / 9:16,
  LIVE badge, translated captions) for a 24/7 YouTube stream — see `stream/`.
- **Runs offline with no API keys** in deterministic mock mode; plug in any
  OpenAI-compatible endpoint or Cloudflare Workers AI (free tier) for LLM dialogue.

Day 1 canon is seeded: *The Day the Rocket Went Up* — Box City, sweetheart, zoom-rocket,
warmth 86, tension 26.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Browser (Vite + TypeScript)"]
    Scene["Three.js 3D dollhouse"]
    UI["Thoughts · captions · economy · god mode"]
    TTS["speechSynthesis voices"]
    Rec["MediaRecorder session capture"]
  end
  subgraph Server["Node + Fastify"]
    API["REST API"]
    Engine["Agent engine: perceive-think-plan-act-reflect"]
    Econ["Deterministic economy + needs"]
    LLM["LLM abstraction"]
  end
  DB[("SQLite (node:sqlite)")]
  Providers["OpenAI-compatible / Cloudflare Workers AI / mock"]
  Stream["ffmpeg RTMP → YouTube 24/7"]

  UI --> API
  Scene --> API
  API --> Engine
  Engine --> Econ
  Engine --> LLM
  LLM --> Providers
  Engine --> DB
  Stream --> Scene
```

Thinking/speaking is LLM-driven when a provider is configured; economy, needs and
learning bookkeeping are deterministic code, so tokens are spent only on thoughts
and speech.

## Quick start

```bash
npm install
cp .env.example .env   # optional — no keys needed for mock mode
npm run dev            # client :5173, server :8787
```

Production:

```bash
npm run build
npm start              # serves API + built frontend on :8787
npm test               # vitest: engine, economy, memory
```

## Deploy (free tier)

- **Backend + frontend, one service**: Render free tier via `render.yaml`
  (health check `/health`). Free-tier disk is ephemeral, so durable state
  lives in **Neon free Postgres**: create a free Neon project, set its
  connection string as `DATABASE_URL` in the Render dashboard (never in
  git). The world (day, Mike's age anchor, memories, economy, events,
  LLM budget) persists in an `agentic_family_state` JSONB row across
  restarts. Without `DATABASE_URL` it falls back to local SQLite.
- **Beat budget**: the Cloudflare free pool (10,000 neurons/day,
  account-wide, resets 00:00 UTC) is protected by watched/unwatched
  cadence (unwatched beats every `UNWATCHED_BEAT_SECONDS`, default 300s),
  a daily LLM call cap (`LLM_DAILY_CALL_BUDGET`, default 600), and a
  circuit breaker that stops LLM attempts after a 429 quota error until
  the reset. `/health` reports budget, breaker, persistence and viewer
  state. Mock beats keep the house alive when the LLM is gated.
- **Frontend on Vercel** (optional): `vercel.json` builds the client and proxies
  `/api` to the Render service; update the Render URL there after first deploy.
- Set LLM keys in the host dashboard only — never in git. See `.env.example`.

## 24/7 streaming

`stream/stream.sh` renders the scene headlessly (Xvfb + Chromium) and pushes
H.264/AAC to YouTube over RTMP with ffmpeg. The stream key is read **only** from
the `YOUTUBE_STREAM_KEY` environment variable. Run it under systemd/supervisor for
auto-restart. Start with an unlisted test stream.

## Project layout

```
src/engine/   agent engine, memory, economy, LLM abstraction, seed (Day 1)
src/server/   Fastify API + SQLite persistence
src/client/   Three.js dollhouse, UI, voices, recording, stream mode
stream/       ffmpeg RTMP 24/7 streaming script
tests/        vitest suites
```

## License

MIT — see [LICENSE](LICENSE). Contributions welcome: [CONTRIBUTING.md](CONTRIBUTING.md).
