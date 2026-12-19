import { lineFingerprint } from '../engine/tts-text.js';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureStateShape } from '../engine/beat.js';
import { beatDelayMs, budgetConfigFromEnv, budgetHealth, isWatched, llmGate } from '../engine/budget.js';
import { ensureLifeAnchor, reanchorLife, syncAgesFromAnchor } from '../engine/life.js';
import { activateEvent, resolveEvent, setWhisper } from '../engine/events.js';
import type { AgentId } from '../engine/types.js';
import { getProvider } from '../engine/llm.js';
import { nextBeatDelayMs } from '../engine/playback.js';
import { advanceDay, advanceHour, runBeat } from '../engine/simulation.js';
import { createStore } from './store.js';
import { prefetchLine, synthesizeLine, ttsHealth } from './tts.js';

const app = Fastify({ logger: true });

// No HTTP caching anywhere it can go stale: API + HTML always fresh.
// (Hashed Vite assets may cache; index.html must not.)
app.addHook('onSend', async (req, reply) => {
  const type = String(reply.getHeader('content-type') ?? '');
  if (req.url.startsWith('/api/') || req.url === '/health' || type.includes('text/html')) {
    reply.header('cache-control', 'no-store');
  }
});
await app.register(cors, { origin: true });

// Durable store: Neon Postgres when DATABASE_URL is set (Render's free
// disk is ephemeral), local SQLite otherwise. See store.ts.
const { store, state: loadedState } = await createStore();
let state = ensureStateShape(loadedState);
ensureLifeAnchor(state, Date.now());
syncAgesFromAnchor(state, Date.now());
const persist = () => store.save(state);
persist();

// Flush pending Neon writes on shutdown so a redeploy loses nothing.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void store.flush().finally(() => process.exit(0));
  });
}

// --- The living loop -------------------------------------------------------
// Continuous turn-taking, no dead air: each beat is ONE freshly generated
// line from the next speaker, reacting to the actual previous line, with
// the other two agents' listening thoughts attached. The next turn is
// PREFETCHED — generation starts while the current line is still playing,
// timed by its estimated playback duration — so when an agent finishes
// speaking, the next agent's fresh line is already there and they answer
// back-to-back with only a natural pause. BEAT_SECONDS is now the cap /
// idle ceiling (default 40s), not a fixed clock. The household clock
// advances SIM_MINUTES_PER_BEAT simulated minutes per real minute; aging
// is by real elapsed time, so Mike grows exactly one day per real day.
// LLM quota out -> varied mock turns at the same cadence; never freezes,
// never repeats. Pause (state.paused) stops the loop.
const beatCapSeconds = Math.min(3600, Math.max(5, Number(process.env.BEAT_SECONDS ?? 40) || 40));
// Beat budget (budget.ts): watched = full cadence, unwatched = slow,
// daily LLM call cap + 429 circuit breaker protect the shared pool.
const budgetCfg = budgetConfigFromEnv();
let lastViewerPollMs: number | null = null;
const simMinutesPerRealMinute = Math.min(60, Math.max(0.1, Number(process.env.SIM_MINUTES_PER_BEAT ?? 3) || 3));
let beating = false;
let lastBeatWall = Date.now();
let nextBeatAt = Date.now() + 3_000;
let lastDelayMs = 3_000;
let lastGenerationMs = 4_000; // measured; drives prefetch lead
let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(delayMs: number): void {
  lastDelayMs = delayMs;
  nextBeatAt = Date.now() + delayMs;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void livingBeat(), delayMs);
  timer.unref?.();
}

async function livingBeat(): Promise<void> {
  if (beating) { schedule(2_000); return; }
  if (state.paused) { schedule(5_000); return; } // poll for resume
  beating = true;
  const startedAt = Date.now();
  try {
    const elapsedSeconds = Math.max(1, (startedAt - lastBeatWall) / 1000);
    syncAgesFromAnchor(state, startedAt);
    const lines = await runBeat(state, {
      simMinutes: Math.max(0.2, simMinutesPerRealMinute * elapsedSeconds / 60),
      ageDays: elapsedSeconds / 86400,
      now: startedAt,
      dailyCallBudget: budgetCfg.dailyCallBudget,
    });
    syncAgesFromAnchor(state, Date.now());
    lastBeatWall = startedAt;
    lastGenerationMs = Date.now() - startedAt;
    persist();
    // Prefetch realistic-voice audio for the fresh line while the
    // previous one is still playing, so speech never waits on synthesis.
    for (const line of lines) {
      if (line.speaker !== 'world') {
        prefetchLine(line.speaker, line.original,
          state.agents.mike.ageYears, state.agents[line.speaker].mood);
      }
    }
    app.log.info(
      { beat: state.beatCount, topic: state.lastTopic, source: state.lastBeatSource,
        speaker: lines[lines.length - 1]?.speaker, lastLlmError: state.lastLlmError ?? null },
      'living turn',
    );
    // Prefetch the next turn so it lands as this line finishes playing.
    // Unwatched (no /api/home poll recently) the house slows right down
    // to protect the shared free neuron pool; watched on mock (daily
    // cap / circuit open) it still lives at a slower cadence.
    const naturalDelayMs = nextBeatDelayMs(lines, {
      maxBeatSeconds: beatCapSeconds,
      generationLeadMs: Math.min(8_000, Math.max(1_000, lastGenerationMs)),
      // Voice must be synthesized before the current audio ends, or
      // text runs ahead of voice. Measured TTS latency drives the lead.
      synthesisLeadMs: Math.min(6_000, Math.max(500, ttsHealth().lastLatencyMs ?? 1_500)),
    });
    schedule(beatDelayMs({
      naturalDelayMs,
      watched: isWatched(lastViewerPollMs, Date.now(), budgetCfg.watchedWindowSeconds),
      llmAllowed: llmGate(state, Date.now(), budgetCfg.dailyCallBudget).allowed,
      unwatchedBeatSeconds: budgetCfg.unwatchedBeatSeconds,
    }));
  } catch (err) {
    app.log.error(err, 'living turn failed; retrying shortly');
    schedule(5_000);
  } finally {
    beating = false;
  }
}

// First turn soon after boot so a fresh deploy is visibly alive.
schedule(3_000);

app.get('/health', async () => ({
  ok: true,
  day: state.day,
  hour: state.hour,
  minute: state.minute ?? 0,
  provider: getProvider().name,
  beatCount: state.beatCount ?? 0,
  lastBeatAt: state.lastBeatAt ?? null,
  lastBeatSource: state.lastBeatSource ?? null,
  lastTopic: state.lastTopic ?? null,
  paused: state.paused,
  beatSeconds: beatCapSeconds,
  beatCapSeconds,
  lastDelayMs,
  lastGenerationMs,
  nextBeatInSeconds: Math.max(0, Math.round((nextBeatAt - Date.now()) / 1000)),
  lastLlmError: state.lastLlmError ?? getProvider().lastError ?? null,
  llmStats: state.llmStats ?? null,
  conversation: state.conversation ?? null,
  activeEvents: (state.activeEvents ?? []).map((e) => ({
    id: e.id, description: e.description, kind: e.kind, phase: e.phase,
    turnsElapsed: e.turnsElapsed, durationTurns: e.durationTurns,
  })),
  tts: ttsHealth(),
  budget: budgetHealth(state, Date.now(), budgetCfg),
  persistence: store.health(),
  viewer: {
    watched: isWatched(lastViewerPollMs, Date.now(), budgetCfg.watchedWindowSeconds),
    lastPollAt: lastViewerPollMs ? new Date(lastViewerPollMs).toISOString() : null,
    watchedWindowSeconds: budgetCfg.watchedWindowSeconds,
  },
  mikeAgeYears: state.agents.mike.ageYears,
}));
app.get('/api/home', async () => {
  const wasWatched = isWatched(lastViewerPollMs, Date.now(), budgetCfg.watchedWindowSeconds);
  lastViewerPollMs = Date.now();
  if (!wasWatched && !state.paused && nextBeatAt - Date.now() > 10_000) {
    schedule(1_500); // viewer arrived: living cadence resumes now
  }
  return state;
});

// Realistic voices: server-synthesized neural audio (see tts.ts).
// Public endpoint, so: short text cap + per-IP token bucket; results
// are cached server-side, and the client falls back to
// speechSynthesis on 503.
const ttsBuckets = new Map<string, { tokens: number; at: number }>();
app.post<{ Body: { speaker: string; text: string; mikeAge?: number; mood?: string } }>(
  '/api/tts',
  async (req, reply) => {
    const { speaker, text } = req.body ?? {};
    if (speaker !== 'viv' && speaker !== 'bob' && speaker !== 'mike') {
      return reply.code(400).send({ error: 'speaker must be viv, bob or mike' });
    }
    if (!text || typeof text !== 'string' || text.trim().length < 1 || text.length > 300) {
      return reply.code(400).send({ error: 'text required (max 300 chars)' });
    }
    const now = Date.now();
    const bucket = ttsBuckets.get(req.ip) ?? { tokens: 30, at: now };
    bucket.tokens = Math.min(30, bucket.tokens + (now - bucket.at) / 1000);
    bucket.at = now;
    if (bucket.tokens < 1) {
      ttsBuckets.set(req.ip, bucket);
      return reply.code(429).send({ error: 'tts rate limit' });
    }
    bucket.tokens -= 1;
    ttsBuckets.set(req.ip, bucket);
    try {
      const result = await synthesizeLine(
        speaker, text.trim(),
        Math.min(30, Math.max(0, Number(req.body.mikeAge ?? 2) || 2)),
        String(req.body.mood ?? '').slice(0, 40),
      );
      return reply
        .header('content-type', result.contentType)
        .header('x-tts-provider', result.provider)
        .header('x-tts-playback-rate', String(result.playbackRate))
        .header('cache-control', 'no-store')
        .header('x-tts-line-hash', lineFingerprint(speaker, text.trim(), Math.min(30, Math.max(0, Number(req.body.mikeAge ?? 2) || 2)), String(req.body.mood ?? '').slice(0, 40)))
        .send(result.audio);
    } catch (err) {
      app.log.warn({ err: err instanceof Error ? err.message : String(err) }, 'tts failed');
      return reply.code(503).send({ error: 'tts unavailable' });
    }
  },
);
app.get('/api/dictionary', async () => state.lexicon);
app.get('/api/ledger', async () => state.economy.ledger.slice(-100));
app.get('/api/days', async () => state.days);

app.post<{ Body: { hours?: number; day?: boolean } }>('/api/advance', async (req) => {
  if (req.body?.day) await advanceDay(state);
  else for (let i = 0; i < Math.min(24, req.body?.hours ?? 1); i++) await advanceHour(state);
  reanchorLife(state, Date.now()); // manual skip survives the anchor sync
  persist();
  return state;
});

/**
 * God mode: drop an event into their world. It activates IMMEDIATELY —
 * surroundings, banner and economy change on the next poll (seconds),
 * the family reacts from the next turn, and the arc persists
 * (arrival → adapting → resolving) until it resolves or is ended here.
 */
app.post<{ Body: { event: string } }>('/api/events', async (req, reply) => {
  const event = req.body?.event?.trim();
  if (!event) return reply.code(400).send({ error: 'event required' });
  const arc = activateEvent(state, event.slice(0, 200));
  persist();
  return { active: arc, activeEvents: state.activeEvents };
});

/** End an active event arc now (god-mode resolve button). */
app.post<{ Body: { id: string } }>('/api/events/resolve', async (req, reply) => {
  const id = req.body?.id?.trim();
  if (!id) return reply.code(400).send({ error: 'id required' });
  const resolved = resolveEvent(state, id);
  if (!resolved) return reply.code(404).send({ error: 'no such active event' });
  persist();
  return { resolved, activeEvents: state.activeEvents };
});

/** Whisper: a strong multi-turn nudge to one chosen agent (default Viv). */
app.post<{ Body: { whisper: string | null; agent?: string } }>('/api/whisper', async (req) => {
  const agent: AgentId = req.body?.agent === 'bob' || req.body?.agent === 'mike'
    ? req.body.agent : 'viv';
  setWhisper(state, req.body?.whisper?.slice(0, 200) ?? null, agent);
  persist();
  return { whisper: state.whisper, whisperState: state.whisperState };
});

/** Pause/resume — pausing also stops the living loop. */
app.post<{ Body: { paused: boolean } }>('/api/settings', async (req) => {
  state.paused = Boolean(req.body?.paused);
  persist();
  return { paused: state.paused };
});

// Serve the built frontend in production (single-service deploy works too).
const clientDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'client');
if (existsSync(clientDir)) {
  await app.register(fastifyStatic, { root: clientDir, wildcard: false });
  app.get('/*', async (_req, reply) => reply.sendFile('index.html'));
}

const port = Number(process.env.PORT ?? 8787);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
console.log(
  `The Agentic Family — day ${state.day}, provider ${getProvider().name}, ` +
  `continuous turn-taking (cap ${beatCapSeconds}s, unwatched ${budgetCfg.unwatchedBeatSeconds}s, ` +
  `LLM budget ${budgetCfg.dailyCallBudget}/UTC-day), persistence ${store.mode}, http://localhost:${port}`,
);
