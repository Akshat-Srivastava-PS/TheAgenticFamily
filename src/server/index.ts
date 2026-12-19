import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureStateShape } from '../engine/beat.js';
import { getProvider } from '../engine/llm.js';
import { advanceDay, advanceHour, runBeat } from '../engine/simulation.js';
import { FamilyDb } from './db.js';

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const db = new FamilyDb();
let state = ensureStateShape(db.load());
const persist = () => db.save(state);

// --- The living loop -------------------------------------------------------
// Every BEAT_SECONDS the family generates a brand-new scene beat: they move
// between rooms, talk, argue, make up, and react to queued god-mode events.
// The household clock advances SIM_MINUTES_PER_BEAT simulated minutes per
// beat (slightly accelerated for watchability); aging is by real elapsed
// time, so Mike still grows exactly one day per real day. When the LLM
// quota runs out the engine falls back to varied deterministic beats —
// the house never freezes. Pause (state.paused) stops the loop.
const beatSeconds = Math.min(3600, Math.max(5, Number(process.env.BEAT_SECONDS ?? 60) || 60));
const simMinutesPerBeat = Math.min(60, Math.max(1, Number(process.env.SIM_MINUTES_PER_BEAT ?? 3) || 3));
let beating = false;

async function livingBeat(): Promise<void> {
  if (state.paused || beating) return;
  beating = true;
  try {
    const lines = await runBeat(state, {
      simMinutes: simMinutesPerBeat,
      ageDays: beatSeconds / 86400,
    });
    persist();
    app.log.info(
      { beat: state.beatCount, topic: state.lastTopic, source: state.lastBeatSource, lines: lines.length },
      'living beat',
    );
  } catch (err) {
    app.log.error(err, 'living beat failed; will retry next interval');
  } finally {
    beating = false;
  }
}

// First beat soon after boot so a fresh deploy is visibly alive, then steady.
setTimeout(() => void livingBeat(), 8_000).unref?.();
setInterval(() => void livingBeat(), beatSeconds * 1000).unref?.();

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
  beatSeconds,
}));
app.get('/api/home', async () => state);
app.get('/api/dictionary', async () => state.lexicon);
app.get('/api/ledger', async () => state.economy.ledger.slice(-100));
app.get('/api/days', async () => state.days);

app.post<{ Body: { hours?: number; day?: boolean } }>('/api/advance', async (req) => {
  if (req.body?.day) await advanceDay(state);
  else for (let i = 0; i < Math.min(24, req.body?.hours ?? 1); i++) await advanceHour(state);
  persist();
  return state;
});

/** God mode: drop an event into their world; the next beat reacts to it. */
app.post<{ Body: { event: string } }>('/api/events', async (req, reply) => {
  const event = req.body?.event?.trim();
  if (!event) return reply.code(400).send({ error: 'event required' });
  state.queuedEvents.push(event.slice(0, 200));
  persist();
  return { queued: state.queuedEvents };
});

app.post<{ Body: { whisper: string | null } }>('/api/whisper', async (req) => {
  state.whisper = req.body?.whisper?.slice(0, 200) ?? null;
  persist();
  return { whisper: state.whisper };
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
  `living beat every ${beatSeconds}s, http://localhost:${port}`,
);
