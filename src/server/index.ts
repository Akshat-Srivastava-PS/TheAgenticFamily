import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getProvider } from '../engine/llm.js';
import { advanceDay, advanceHour } from '../engine/simulation.js';
import { FamilyDb } from './db.js';

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const db = new FamilyDb();
let state = db.load();
const persist = () => db.save(state);

app.get('/health', async () => ({ ok: true, day: state.day, provider: getProvider().name }));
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

/** God mode: drop an event into their world. */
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
console.log(`The Agentic Family — day ${state.day}, provider ${getProvider().name}, http://localhost:${port}`);
