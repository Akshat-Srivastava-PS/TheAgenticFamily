import { describe, expect, it } from 'vitest';
import { buildTurnPrompt, ensureStateShape } from '../src/engine/beat.js';
import {
  beatDelayMs, budgetHealth, isQuotaError, isWatched, llmGate, nextUtcMidnightMs,
} from '../src/engine/budget.js';
import { ensureLifeAnchor, syncAgesFromAnchor } from '../src/engine/life.js';
import type { LlmProvider } from '../src/engine/llm.js';
import { seedState } from '../src/engine/seed.js';
import { runBeat } from '../src/engine/simulation.js';
import { topicDirective } from '../src/engine/variety.js';
import { NeonStore } from '../src/server/store.js';

const DAY1 = Date.UTC(2026, 11, 19, 15, 0, 0); // Sat Dec 19 2026, 10 AM ET
const QUOTA_MSG =
  '@cf/meta/llama-3.1-8b-instruct-fp8-fast → HTTP 429: 4006 AiError: ' +
  'you have used up your daily free allocation of 10,000 neurons';

function countingLlm(reply: string | null, error: string | null = null) {
  const provider: LlmProvider & { calls: number } = {
    name: 'fake-llm', lastError: error, calls: 0,
    async complete() { provider.calls++; return reply; },
  };
  return provider;
}

const goodReply = (speaker: string, line: string) => JSON.stringify({
  topic: 'a fresh subject', tone: 'warm', speaker, original: line,
  moves: { viv: 'kitchen', bob: 'living', mike: 'living' },
  thoughts: { viv: 'listening well', bob: 'thinking it over', mike: 'rocket soon' },
  warmthDelta: 1, tensionDelta: 0,
});

describe('daily LLM budget', () => {
  it('caps LLM calls per UTC day, then mock beats with zero spend', async () => {
    const s = seedState();
    let n = 0;
    const llm: LlmProvider & { calls: number } = {
      name: 'fake-llm', lastError: null, calls: 0,
      async complete() {
        llm.calls++;
        const speaker = ['viv', 'bob', 'mike'][n % 3];
        return goodReply(speaker, `Completely new thought number ${n++} about the garden gate`);
      },
    };
    for (let i = 0; i < 5; i++) {
      await runBeat(s, { provider: llm, now: DAY1 + i * 1000, dailyCallBudget: 3 });
    }
    expect(llm.calls).toBe(3);
    expect(s.llmBudget?.llmCallsUsed).toBe(3);
    expect(s.lastBeatSource).toBe('mock-budget');
    const health = budgetHealth(s, DAY1, { dailyCallBudget: 3, unwatchedBeatSeconds: 300, watchedWindowSeconds: 90 });
    expect(health.remaining).toBe(0);
    expect(health.gateReason).toBe('budget-exhausted');
    expect(health.resetsAt).toBe(new Date(nextUtcMidnightMs(DAY1)).toISOString());
  });

  it('counter resets on the next UTC day', async () => {
    const s = seedState();
    const llm = countingLlm(null, 'HTTP 500: boom');
    await runBeat(s, { provider: llm, now: DAY1, dailyCallBudget: 1 });
    expect(llm.calls).toBe(1);
    await runBeat(s, { provider: llm, now: DAY1 + 60_000, dailyCallBudget: 1 });
    expect(llm.calls).toBe(1); // capped same day
    const nextDay = nextUtcMidnightMs(DAY1) + 1000;
    await runBeat(s, { provider: llm, now: nextDay, dailyCallBudget: 1 });
    expect(llm.calls).toBe(2); // pool refilled, budget reset
    expect(s.llmBudget?.utcDay).toBe('2026-12-20');
  });

  it('budget survives a serialize/reload cycle (restart cannot re-burn)', async () => {
    const s = seedState();
    const llm = countingLlm(null, 'HTTP 500: boom');
    await runBeat(s, { provider: llm, now: DAY1, dailyCallBudget: 5 });
    const revived = ensureStateShape(JSON.parse(JSON.stringify(s)));
    expect(revived.llmBudget?.llmCallsUsed).toBe(1);
    expect(llmGate(revived, DAY1, 5).remaining).toBe(4);
  });
});

describe('quota circuit breaker', () => {
  it('recognizes the Cloudflare quota wall', () => {
    expect(isQuotaError(QUOTA_MSG)).toBe(true);
    expect(isQuotaError('HTTP 500: internal')).toBe(false);
    expect(isQuotaError(null)).toBe(false);
  });

  it('429 trips the breaker: no further LLM attempts until 00:00 UTC', async () => {
    const s = seedState();
    const llm = countingLlm(null, QUOTA_MSG);
    await runBeat(s, { provider: llm, now: DAY1, dailyCallBudget: 600 });
    expect(llm.calls).toBe(1);
    expect(s.llmBudget?.circuitOpenUntil).toBe(new Date(nextUtcMidnightMs(DAY1)).toISOString());
    for (let i = 0; i < 4; i++) {
      await runBeat(s, { provider: llm, now: DAY1 + (i + 1) * 60_000, dailyCallBudget: 600 });
    }
    expect(llm.calls).toBe(1); // zero retry burn against the dead pool
    expect(s.lastBeatSource).toBe('mock-circuit');
    // After the reset the breaker clears and LLM is attempted again.
    await runBeat(s, { provider: llm, now: nextUtcMidnightMs(DAY1) + 1000, dailyCallBudget: 600 });
    expect(llm.calls).toBe(2);
  });
});

describe('watched / unwatched cadence', () => {
  it('unwatched slows to 5 minutes; watched keeps natural pace', () => {
    expect(isWatched(DAY1, DAY1 + 60_000, 90)).toBe(true);
    expect(isWatched(DAY1, DAY1 + 120_000, 90)).toBe(false);
    expect(isWatched(null, DAY1, 90)).toBe(false);
    expect(beatDelayMs({ naturalDelayMs: 6_000, watched: true, llmAllowed: true, unwatchedBeatSeconds: 300 }))
      .toBe(6_000);
    expect(beatDelayMs({ naturalDelayMs: 6_000, watched: false, llmAllowed: true, unwatchedBeatSeconds: 300 }))
      .toBe(300_000);
    // Watched but capped/circuit: mock still lives, at a slower cadence.
    expect(beatDelayMs({ naturalDelayMs: 6_000, watched: true, llmAllowed: false, unwatchedBeatSeconds: 300 }))
      .toBe(60_000);
    // Unwatched day worst case: 288 beats, and the 600 cap still binds.
    expect(Math.floor(86400 / 300)).toBe(288);
  });
});

describe('Neon persistence (fake SQL)', () => {
  function fakeNeon() {
    const rows = new Map<string, unknown>();
    const queries: string[] = [];
    const sql = Object.assign(
      async () => { throw new Error('tagged template not used'); },
      {
        query: async (text: string, params: unknown[] = []) => {
          queries.push(text);
          if (text.startsWith('CREATE TABLE')) return [];
          if (text.startsWith('SELECT')) {
            const state = rows.get(String(params[0]));
            return state ? [{ state }] : [];
          }
          if (text.startsWith('INSERT')) {
            rows.set(String(params[0]), JSON.parse(String(params[2])));
            return [];
          }
          throw new Error(`unexpected query: ${text}`);
        },
      },
    );
    return { sql: sql as never, rows, queries };
  }

  it('seeds an empty DB, persists, and a restart reloads the same world', async () => {
    const { sql } = fakeNeon();
    const store1 = new NeonStore('postgres://unused', sql);
    const s = ensureStateShape(await store1.load());
    expect(s.day).toBe(1);
    ensureLifeAnchor(s, DAY1);
    s.day = 9;
    s.beatCount = 1234;
    s.economy.balance = 777_000;
    s.llmBudget = { utcDay: '2026-12-19', llmCallsUsed: 42, circuitOpenUntil: null, lastQuotaError: null };
    store1.save(s);
    await store1.flush();
    expect(store1.health().mode).toBe('neon');
    expect(store1.health().durable).toBe(true);
    expect(store1.health().lastWriteAt).toBeTruthy();

    // Simulated restart: new store instance, same database.
    const store2 = new NeonStore('postgres://unused', sql);
    const revived = ensureStateShape(await store2.load());
    expect(revived.day).toBe(9);
    expect(revived.beatCount).toBe(1234);
    expect(revived.economy.balance).toBe(777_000);
    expect(revived.llmBudget?.llmCallsUsed).toBe(42);
    // Mike aged by real time across the "restart": +2 real days.
    syncAgesFromAnchor(revived, DAY1 + 2 * 86400 * 1000);
    expect(revived.agents.mike.ageYears).toBeCloseTo(2 + 2 / 365, 6);
  });

  it('write failures are reported in health, never thrown into the loop', async () => {
    const failing = Object.assign(async () => [], {
      query: async (text: string) => {
        if (text.startsWith('CREATE TABLE')) return [];
        if (text.startsWith('SELECT')) return [{ state: seedState() }];
        throw new Error('connection reset');
      },
    });
    const store = new NeonStore('postgres://unused', failing as never);
    const s = await store.load();
    store.save(s);
    await store.flush(); // must not throw
    expect(store.health().lastError).toContain('connection reset');
  });
});

describe('prompt size (neuron proxy)', () => {
  it('turn prompt stays compact after the trim', async () => {
    const s = seedState();
    const mock: LlmProvider = { name: 'mock', complete: async () => null };
    for (let i = 0; i < 10; i++) await runBeat(s, { provider: mock });
    const directive = topicDirective(s, 'viv', [], { eventAnchored: false });
    const { system, user } = buildTurnPrompt(s, 'viv', directive);
    const chars = system.length + user.length;
    // ~4 chars/token. Pre-trim prompt measured ~3,700 chars (~925
    // tokens); trimmed prompt must stay under 3,200 (~800 tokens).
    expect(chars).toBeLessThan(3200);
    expect(system).toContain('PURE ENGLISH ONLY');
  });
});
