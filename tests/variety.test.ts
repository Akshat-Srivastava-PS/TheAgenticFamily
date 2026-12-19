import { describe, expect, it } from 'vitest';
import {
  isEnglishLine, parseTurnReply, parseTurnReplyDetailed, repairTruncatedJson,
} from '../src/engine/beat.js';
import type { LlmProvider } from '../src/engine/llm.js';
import { seedState } from '../src/engine/seed.js';
import { runBeat } from '../src/engine/simulation.js';
import {
  assessLine, lineSimilarity, overusedWords, recordTopic, topicDirective,
  topicLifespan,
} from '../src/engine/variety.js';
import { LineQueue } from '../src/client/queue.js';
import type { Utterance } from '../src/engine/types.js';

const mock: LlmProvider = { name: 'mock', complete: async () => null };

describe('semantic anti-repetition', () => {
  const circling = [
    { speaker: 'mike', original: 'Mama, my rocket wants dinner too!' },
    { speaker: 'viv', original: 'Sweetheart, the rocket cannot eat dinner.' },
    { speaker: 'bob', original: 'The rocket will definitely enjoy the crackers.' },
    { speaker: 'mike', original: 'Rocket dinner! Rocket crackers!' },
    { speaker: 'viv', original: 'Enough rocket dinner talk, eat your rice.' },
  ];

  it('rejects paraphrases, not just exact repeats', () => {
    const a = assessLine('The rocket cannot eat dinner, sweetheart.', 'viv', circling);
    expect(a.nearDuplicate).toBe(true);
    expect(a.similarity).toBeGreaterThan(0.4);
  });

  it('rejects keyword-orbit lines (saturated nouns)', () => {
    const a = assessLine('Rocket dinner again after bath?', 'bob', circling);
    expect(a.nearDuplicate).toBe(true);
    expect(a.saturatedWords).toContain('rocket');
    expect(overusedWords(circling).map((o) => o.word)).toContain('rocket');
  });

  it('lets a genuinely new subject through', () => {
    const a = assessLine('Shall we call Grandma on Sunday morning?', 'bob', circling);
    expect(a.nearDuplicate).toBe(false);
  });

  it('similarity is symmetric-ish and bounded', () => {
    expect(lineSimilarity('the blue cup is mine', 'my blue cup')).toBeGreaterThan(0.4);
    expect(lineSimilarity('garden tea outside', 'office deploy checklist')).toBeLessThan(0.2);
  });
});

describe('topic arc', () => {
  it('lifespan is 4-7 turns and pivot fires after it', () => {
    const s = seedState();
    s.conversation = {
      topic: 'cooking together', turnsOnTopic: 0, topicStartedBeat: 0, recentTopics: [],
    };
    const life = topicLifespan('cooking together');
    expect(life).toBeGreaterThanOrEqual(4);
    expect(life).toBeLessThanOrEqual(7);
    let d = topicDirective(s, 'viv', []);
    expect(d.pivot).toBe(false);
    s.conversation.turnsOnTopic = life;
    d = topicDirective(s, 'viv', []);
    expect(d.pivot).toBe(true);
    expect(d.suggestedTopic).toBeTruthy();
    expect(lineSimilarity(d.suggestedTopic, 'cooking together')).toBeLessThan(0.35);
  });

  it('recordTopic resets on pivot, increments on continuation', () => {
    const s = seedState();
    recordTopic(s, 'cooking together');
    recordTopic(s, 'cooking together');
    expect(s.conversation!.turnsOnTopic).toBe(2);
    recordTopic(s, 'planning a small outing');
    expect(s.conversation!.turnsOnTopic).toBe(1);
    expect(s.conversation!.recentTopics).toContain('cooking together');
  });

  it('mock conversation changes topics and never circles semantically', async () => {
    const s = seedState();
    const topics: string[] = [];
    const lines: { speaker: string; original: string }[] = [];
    let maxSimilarity = 0;
    for (let i = 0; i < 36; i++) {
      const [line] = await runBeat(s, { provider: mock });
      expect(isEnglishLine(line.original)).toBe(true);
      const a = assessLine(line.original, line.speaker, lines.slice(-12));
      maxSimilarity = Math.max(maxSimilarity, a.similarity);
      expect(a.nearDuplicate).toBe(false);
      lines.push({ speaker: line.speaker, original: line.original });
      if (topics[topics.length - 1] !== s.lastTopic) topics.push(s.lastTopic!);
    }
    expect(new Set(topics).size).toBeGreaterThanOrEqual(4);
    expect(maxSimilarity).toBeLessThan(0.55);
  });
});

describe('LLM reply robustness', () => {
  it('salvages truncated JSON (the live 671-934 char failures)', () => {
    const truncated =
      '{"topic":"rain plans","tone":"warm","speaker":"bob",' +
      '"original":"Rain is coming, let us bring the clothes inside",' +
      '"moves":{"bob":"garden","viv":"living","mike":"living"},' +
      '"thoughts":{"viv":"He noticed the sky first","mike":"Rain dance soon",' +
      '"bob":"Clothes first, heroics later"},"warmthDelta":1,"tensionDel';
    const r = parseTurnReplyDetailed(truncated, 'bob', []);
    expect(r.turn?.line.original).toContain('Rain is coming');
    expect(r.turn?.thoughts.viv).toContain('noticed');
    expect(() => JSON.parse(repairTruncatedJson(truncated))).not.toThrow();
  });

  it('salvages a line truncated mid-string', () => {
    const r = parseTurnReplyDetailed(
      '{"topic":"tea","speaker":"viv","original":"Tea is ready, come and si',
      'viv', [],
    );
    expect(r.turn?.line.original).toContain('Tea is ready');
  });

  it('coerces speaker to the rotation (no same-person repeats)', () => {
    const reply = JSON.stringify({
      topic: 'garden', tone: 'warm', speaker: 'viv',
      original: 'The garden looks lovely this evening.',
      moves: {}, thoughts: {},
    });
    const turn = parseTurnReply(reply, 'bob', []);
    expect(turn?.line.speaker).toBe('bob');
  });

  it('rejects non-English lines with a reason', () => {
    expect(isEnglishLine('Mama, khana kha lo pehle, bahut bhookh hai')).toBe(false);
    expect(isEnglishLine('Mama, dinner is ready, come and eat.')).toBe(true);
    const r = parseTurnReplyDetailed(JSON.stringify({
      topic: 'food', speaker: 'viv', original: 'Khana tayyar hai, sab aa jao khane',
      moves: {}, thoughts: {},
    }), 'viv', []);
    expect(r.turn).toBeNull();
    expect(r.reason).toBe('non-english');
  });

  it('retries once with feedback after a semantic repeat, then succeeds', async () => {
    const s = seedState();
    // Seed a circling recent line from Viv.
    s.today.push({
      id: 'seed-1', beat: 0, speaker: 'viv',
      original: 'Sweetheart, the rocket cannot eat dinner.',
      translation: 'Sweetheart, the rocket cannot eat dinner.',
      language: 'English', room: 'kitchen', hour: 19,
    });
    let calls = 0;
    const prompts: string[] = [];
    const llm: LlmProvider = {
      name: 'fake-llm',
      complete: async (_system, user) => {
        calls++;
        prompts.push(user);
        if (calls === 1) {
          return JSON.stringify({
            topic: 'dinner', tone: 'warm', speaker: 'bob',
            original: 'The rocket cannot eat dinner, sweetheart.',
            moves: {}, thoughts: {},
          });
        }
        return JSON.stringify({
          topic: 'weekend plans', tone: 'playful', speaker: 'bob',
          original: 'Shall we visit the park on Saturday morning?',
          moves: { bob: 'living' }, thoughts: { viv: 'Fresh air would help.' },
        });
      },
    };
    const lines = await runBeat(s, { provider: llm });
    expect(calls).toBe(2);
    expect(prompts[1]).toContain('RETRY');
    expect(lines[0].original).toContain('park');
    expect(s.lastBeatSource).toBe('fake-llm');
    expect(s.llmStats!.semanticRejections).toBeGreaterThanOrEqual(1);
    expect(s.llmStats!.retries).toBe(1);
    expect(s.llmStats!.successes).toBe(1);
  });

  it('counts parse failures and falls back after the retry', async () => {
    const s = seedState();
    const garbage: LlmProvider = {
      name: 'fake-llm',
      complete: async () => 'I am a language model and here is a story about a family…',
    };
    const lines = await runBeat(s, { provider: garbage });
    expect(lines).toHaveLength(1);
    expect(s.lastBeatSource).toBe('mock-fallback');
    expect(s.llmStats!.parseFailures).toBe(2);
    expect(s.llmStats!.mockFallbacks).toBe(1);
  });
});

describe('client exactly-once queue', () => {
  const u = (id: string, beat: number): Utterance => ({
    id, beat, speaker: 'viv', original: `line ${id}`, translation: `line ${id}`,
    language: 'English', room: 'living', hour: 19,
  });

  it('dedupes across overlapping polls and never replays audio', () => {
    const q = new LineQueue();
    q.ingest([u('a', 1), u('b', 2)], 2);
    expect(q.length).toBe(1); // first ingest: freshest only
    const first = q.next()!;
    expect(first.id).toBe('b');
    expect(q.claimAudioStart(first)).toBe(true);
    expect(q.claimAudioStart(first)).toBe(false); // toggle-on replay blocked
    // Overlapping polls re-deliver the same lines: nothing re-queues.
    q.ingest([u('a', 1), u('b', 2)], 2);
    q.ingest([u('a', 1), u('b', 2), u('c', 3)], 3);
    expect(q.length).toBe(1);
    expect(q.next()!.id).toBe('c');
    q.ingest([u('c', 3)], 3);
    expect(q.length).toBe(0);
  });

  it('resync drops stale lines permanently', () => {
    const q = new LineQueue();
    q.ingest([u('a', 1)], 1);
    q.next();
    const many = Array.from({ length: 10 }, (_, i) => u(`x${i}`, 2 + i));
    const dropped = q.ingest([u('a', 1), ...many], 11);
    expect(dropped).toBeGreaterThan(0);
    expect(q.length).toBe(2);
    // Dropped lines stay seen: a later poll cannot resurrect them.
    q.ingest(many, 11);
    expect(q.length).toBe(2);
  });
});
