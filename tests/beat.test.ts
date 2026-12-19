import { describe, expect, it } from 'vitest';
import type { LlmProvider } from '../src/engine/llm.js';
import { seedState } from '../src/engine/seed.js';
import { runBeat } from '../src/engine/simulation.js';

const mock: LlmProvider = { name: 'mock', complete: async () => null };

describe('living beats (mock provider)', () => {
  it('generates new, non-repeating lines and moves agents between rooms', async () => {
    const s = seedState();
    const allLines: string[] = [];
    const roomTrail: string[] = [];
    for (let i = 0; i < 8; i++) {
      const lines = await runBeat(s, { provider: mock });
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines.length).toBeLessThanOrEqual(5);
      for (const l of lines) {
        expect(l.id).toBeTruthy();
        expect(allLines).not.toContain(l.original);
        allLines.push(l.original);
      }
      roomTrail.push(`${s.agents.viv.room}/${s.agents.bob.room}/${s.agents.mike.room}`);
    }
    expect(s.beatCount).toBe(8);
    expect(s.lastBeatAt).toBeTruthy();
    expect(s.lastBeatSource).toBe('mock');
    // Rooms genuinely change over beats (purposeful movement, not a tableau).
    expect(new Set(roomTrail).size).toBeGreaterThan(2);
    // Utterance ids unique.
    const ids = s.today.map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('advances the clock slightly and ages Mike by real elapsed time only', async () => {
    const s = seedState();
    const ageBefore = s.agents.mike.ageYears;
    await runBeat(s, { provider: mock, simMinutes: 3, ageDays: 60 / 86400 });
    expect(s.hour).toBe(19);
    expect(s.minute).toBe(3);
    expect(s.agents.mike.ageYears - ageBefore).toBeCloseTo(60 / 86400 / 365, 8);
  });

  it('consumes god-mode events and whispers in the next beat, visibly', async () => {
    const s = seedState();
    s.queuedEvents.push('Dadi arrives for a week');
    s.whisper = 'the garden house is closer than you think';
    const lines = await runBeat(s, { provider: mock });
    expect(s.queuedEvents).toEqual([]);
    expect(s.whisper).toBeNull();
    const text = lines.map((l) => l.original).join(' ');
    expect(text).toContain('Dadi arrives for a week');
    expect(text + s.agents.viv.thought).toContain('garden house');
  });

  it('does nothing while paused', async () => {
    const s = seedState();
    s.paused = true;
    const lines = await runBeat(s, { provider: mock });
    expect(lines).toEqual([]);
    expect(s.beatCount).toBe(0);
  });

  it('prunes stored utterances so state stays bounded', async () => {
    const s = seedState();
    for (let i = 0; i < 500; i++) {
      s.today.push({
        id: `old-${i}`, speaker: 'viv', original: `old line ${i}`,
        translation: `old line ${i}`, language: 'English', room: 'living', hour: 10,
      });
    }
    await runBeat(s, { provider: mock });
    expect(s.today.length).toBeLessThanOrEqual(240);
  });

  it('rolls the day over at midnight with reflection and economy', async () => {
    const s = seedState();
    s.hour = 23;
    s.minute = 59;
    const ledgerBefore = s.economy.ledger.length;
    await runBeat(s, { provider: mock, simMinutes: 3, ageDays: 60 / 86400 });
    expect(s.day).toBe(2);
    expect(s.hour).toBe(0);
    expect(s.minute).toBe(2);
    expect(s.days.length).toBe(2);
    expect(s.economy.ledger.length).toBeGreaterThan(ledgerBefore);
    // Aging stayed real-time even across the simulated midnight.
    expect(s.agents.mike.ageYears).toBeLessThan(2 + 1 / 365);
  });
});

describe('living beats (LLM provider)', () => {
  it('applies LLM moves, thoughts and lines', async () => {
    const s = seedState();
    const llm: LlmProvider = {
      name: 'fake-llm',
      complete: async () => JSON.stringify({
        topic: 'garden plans', tone: 'playful',
        moves: { viv: 'garden', bob: 'garden', mike: 'garden' },
        thoughts: { viv: 'Sun on my face.', bob: 'She is glowing.', mike: 'Ghaas!' },
        plans: { viv: 'Tea outside.' }, moods: { viv: 'bright' },
        utterances: [
          { speaker: 'viv', original: 'Bagiche mein chai piyenge aaj.', translation: 'We will drink tea in the garden today.', language: 'Hindi mix' },
          { speaker: 'bob', original: 'Garden tea, five-star service.', translation: 'Garden tea, five-star service.', language: 'English' },
          { speaker: 'mike', original: 'Ghaas par baithna hai!', translation: 'I want to sit on the grass!', language: 'Hindi mix' },
        ],
        warmthDelta: 2, tensionDelta: -2, newWord: null,
      }),
    };
    const lines = await runBeat(s, { provider: llm });
    expect(s.lastBeatSource).toBe('fake-llm');
    expect(s.agents.viv.room).toBe('garden');
    expect(s.agents.viv.thought).toBe('Sun on my face.');
    expect(lines.map((l) => l.original)).toContain('Garden tea, five-star service.');
  });

  it('falls back to varied mock beats when the LLM fails or repeats itself', async () => {
    const s = seedState();
    const broken: LlmProvider = { name: 'fake-llm', complete: async () => null };
    const a = await runBeat(s, { provider: broken });
    expect(s.lastBeatSource).toBe('mock-fallback');
    expect(a.length).toBeGreaterThanOrEqual(2);

    const repeater: LlmProvider = {
      name: 'fake-llm',
      complete: async () => JSON.stringify({
        topic: 'loop', tone: 'calm', moves: {}, thoughts: {}, plans: {}, moods: {},
        utterances: [
          { speaker: 'viv', original: a[0].original, translation: 'x', language: 'English' },
          { speaker: 'bob', original: a[1].original, translation: 'x', language: 'English' },
        ],
        warmthDelta: 0, tensionDelta: 0, newWord: null,
      }),
    };
    const b = await runBeat(s, { provider: repeater });
    expect(s.lastBeatSource).toBe('mock-fallback');
    for (const l of b) expect(a.map((x) => x.original)).not.toContain(l.original);
  });
});
