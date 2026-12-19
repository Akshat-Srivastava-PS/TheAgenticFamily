import { describe, expect, it } from 'vitest';
import { chooseNextSpeaker, parseTurnReply } from '../src/engine/beat.js';
import { createCloudflareProvider, type LlmProvider } from '../src/engine/llm.js';
import { estimatePlaybackSeconds, nextBeatDelayMs } from '../src/engine/playback.js';
import { seedState } from '../src/engine/seed.js';
import { runBeat } from '../src/engine/simulation.js';

const mock: LlmProvider = { name: 'mock', complete: async () => null };

describe('living beats (mock provider)', () => {
  it('generates new, non-repeating lines and moves agents between rooms', async () => {
    const s = seedState();
    const allLines: string[] = [];
    const roomTrail: string[] = [];
    const speakers: string[] = [];
    for (let i = 0; i < 12; i++) {
      const lines = await runBeat(s, { provider: mock });
      // One freshly generated line per turn.
      expect(lines.length).toBe(1);
      speakers.push(lines[0].speaker);
      for (const l of lines) {
        expect(l.id).toBeTruthy();
        expect(allLines).not.toContain(l.original);
        allLines.push(l.original);
      }
      roomTrail.push(`${s.agents.viv.room}/${s.agents.bob.room}/${s.agents.mike.room}`);
    }
    expect(s.beatCount).toBe(12);
    expect(s.lastBeatAt).toBeTruthy();
    expect(s.lastBeatSource).toBe('mock');
    // Turn-taking: nobody speaks twice in a row, all three get turns.
    for (let i = 1; i < speakers.length; i++) expect(speakers[i]).not.toBe(speakers[i - 1]);
    expect(new Set(speakers).size).toBe(3);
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

  it('turns god-mode events into persistent arcs, visibly, next beat', async () => {
    const s = seedState();
    s.queuedEvents.push('Dadi arrives for a week');
    s.whisper = 'the garden house is closer than you think';
    const lines = await runBeat(s, { provider: mock });
    expect(s.queuedEvents).toEqual([]);
    // The event is now an active arc, not consumed by one line.
    expect(s.activeEvents).toHaveLength(1);
    expect(s.activeEvents![0].kind).toBe('visitor');
    expect(s.activeEvents![0].visitorName).toBe('Dadi');
    // Whisper persists as a multi-turn nudge instead of vanishing.
    expect(s.whisperState?.turnsLeft).toBeGreaterThan(0);
    const text = lines.map((l) => l.original).join(' ');
    expect(text).toContain('Dadi arrives for a week');
    expect(text + s.agents.viv.thought + s.agents.bob.thought).toContain('garden house');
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
    expect(lines).toHaveLength(1);
    expect(lines[0].original).toBe('Bagiche mein chai piyenge aaj.');
  });

  it('falls back to varied mock beats when the LLM fails or repeats itself', async () => {
    const s = seedState();
    const broken: LlmProvider = { name: 'fake-llm', complete: async () => null };
    const a = await runBeat(s, { provider: broken });
    expect(s.lastBeatSource).toBe('mock-fallback');
    expect(a.length).toBe(1);
    expect(s.lastLlmError).toBeTruthy();

    const repeater: LlmProvider = {
      name: 'fake-llm',
      complete: async () => JSON.stringify({
        topic: 'loop', tone: 'calm', moves: {}, thoughts: {}, plans: {}, moods: {},
        utterances: [
          { speaker: 'viv', original: a[0].original, translation: 'x', language: 'English' },
        ],
        warmthDelta: 0, tensionDelta: 0, newWord: null,
      }),
    };
    const b = await runBeat(s, { provider: repeater });
    expect(s.lastBeatSource).toBe('mock-fallback');
    for (const l of b) expect(a.map((x) => x.original)).not.toContain(l.original);
  });
});


describe('continuous turn-taking', () => {
  it('estimates playback and prefetches the next turn before lines finish', () => {
    const lines = [{ original: 'one two three four five six seven eight nine ten' }];
    const playback = estimatePlaybackSeconds(lines);
    expect(playback).toBeGreaterThan(5);
    expect(playback).toBeLessThan(7);
    const delay = nextBeatDelayMs(lines, { maxBeatSeconds: 40 });
    // Generation starts BEFORE playback ends (prefetch), never a minute.
    expect(delay).toBeLessThan(playback * 1000);
    expect(delay).toBeGreaterThanOrEqual(3_000); // generation floor
    const long = nextBeatDelayMs([{ original: Array(200).fill('word').join(' ') }], { maxBeatSeconds: 40 });
    expect(long).toBe(40_000); // cap
    const tiny = nextBeatDelayMs([{ original: 'hi' }], { maxBeatSeconds: 40 });
    expect(tiny).toBe(3_000);
  });

  it('rotates speakers and updates listener thoughts each turn', async () => {
    const s = seedState();
    const seen: string[] = [];
    let thoughtChanges = 0;
    let prevThoughts = JSON.stringify(Object.values(s.agents).map((a) => a.thought));
    for (let i = 0; i < 9; i++) {
      const expected = chooseNextSpeaker(s);
      const lines = await runBeat(s, { provider: mock });
      expect(lines[0].speaker).toBe(expected);
      seen.push(lines[0].speaker);
      const now = JSON.stringify(Object.values(s.agents).map((a) => a.thought));
      if (now !== prevThoughts) thoughtChanges++;
      prevThoughts = now;
    }
    expect(seen.join(',')).toMatch(/viv,bob,mike|bob,mike,viv|mike,viv,bob/);
    expect(thoughtChanges).toBeGreaterThan(4);
  });

  it('never repeats over many mock turns', async () => {
    const s = seedState();
    const all = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const [line] = await runBeat(s, { provider: mock });
      expect(all.has(line.original)).toBe(false);
      all.add(line.original);
    }
  });
});

describe('tolerant LLM turn parsing', () => {
  it('parses fenced, trailing-comma, and truncated replies', () => {
    const fenced = '```json\n{"topic":"chai","tone":"warm","speaker":"bob","original":"Chai banau?",' +
      '"translation":"Shall I make tea?","language":"Hindi mix","moves":{"bob":"kitchen"},' +
      '"thoughts":{"viv":"He noticed.","mike":"Chai garam!"},}\n```';
    const t1 = parseTurnReply(fenced, 'bob', []);
    expect(t1?.line.original).toBe('Chai banau?');
    expect(t1?.thoughts.viv).toContain('noticed');

    const truncated = '{"topic":"rain","speaker":"viv","original":"Baarish aa gayi, kapde andar lao",' +
      '"translation":"Rain is here, bring the clothes in","language":"Hindi mix","thoughts":{"bob":"On it';
    const t2 = parseTurnReply(truncated, 'viv', []);
    expect(t2?.line.speaker).toBe('viv');
    expect(t2?.line.original).toContain('Baarish');

    expect(parseTurnReply('no json at all', 'viv', [])).toBeNull();
    expect(parseTurnReply(fenced, 'bob', ['Chai banau?'])).toBeNull(); // repeat rejected
  });
});

describe('Cloudflare fallback chain (mocked fetch)', () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  it('falls back to a known-good model and remembers it', async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: string) => {
      calls.push(String(url));
      if (String(url).includes('fp8-fast')) {
        return new Response(JSON.stringify({ errors: [{ code: 5007, message: 'model not found' }] }), { status: 400 });
      }
      return ok({ result: { response: '{"speaker":"viv","original":"Namaste ghar"}' } });
    }) as typeof fetch;
    const provider = createCloudflareProvider('acct', 'secret-token', '@cf/meta/llama-3.1-8b-instruct-fp8-fast', fetchFn);
    const out = await provider.complete('sys', 'user');
    expect(out).toContain('Namaste');
    expect(provider.name).toContain('llama-3.1-8b-instruct');
    expect(provider.lastError).toContain('recovered via fallback');
    expect(provider.lastError).not.toContain('secret-token');
    const before = calls.length;
    await provider.complete('sys', 'user');
    // Preferred model first: only one call, no repeat of the broken model.
    expect(calls.length).toBe(before + 1);
    expect(calls[calls.length - 1]).not.toContain('fp8-fast');
  });

  it('does not burn the chain on auth/quota errors, and reports them', async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      return new Response(JSON.stringify({ errors: [{ code: 10000, message: 'authentication error' }] }), { status: 403 });
    }) as typeof fetch;
    const provider = createCloudflareProvider('acct', 'tok', '@cf/meta/llama-3.1-8b-instruct-fp8-fast', fetchFn);
    expect(await provider.complete('sys', 'user')).toBeNull();
    expect(calls).toBe(1);
    expect(provider.lastError).toContain('403');
    expect(provider.lastError).toContain('authentication error');
  });

  it('extracts object-shaped responses', async () => {
    const fetchFn = (async () => ok({ result: { response: { speaker: 'mike', original: 'Loket up!' } } })) as typeof fetch;
    const provider = createCloudflareProvider('acct', 'tok', '@cf/meta/llama-3.1-8b-instruct-fp8-fast', fetchFn);
    expect(await provider.complete('sys', 'user')).toContain('Loket up!');
  });
});
