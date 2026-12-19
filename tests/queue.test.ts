import { describe, expect, it } from 'vitest';
import { LineQueue, type PlayedStore } from '../src/client/queue.js';
import type { Utterance } from '../src/engine/types.js';

const line = (beat: number, text = `line ${beat}`): Utterance => ({
  id: `u-d1-b${beat}-0`, beat, speaker: 'mike', original: text,
  translation: text, language: 'en', room: 'kitchen', hour: 19,
});
const memoryStore = (): PlayedStore & { keys: string[] } => ({
  keys: [],
  load() { return [...this.keys]; },
  save(keys) { this.keys = [...keys]; },
});
/** Simulate main.ts: drain queue, count audio starts per utterance id. */
function drain(q: LineQueue, starts: Map<string, number>): void {
  let u: Utterance | undefined;
  while ((u = q.next())) {
    if (q.claimAudioStart(u)) starts.set(u.id!, (starts.get(u.id!) ?? 0) + 1);
  }
}

describe('exactly-once audio (replay regression)', () => {
  it('reloads never replay the freshest line (the salad-line bug)', () => {
    const store = memoryStore();
    const lines = [line(1), line(2), line(3, 'Too much salad makes tummy mad though')];
    const starts = new Map<string, number>();
    for (let load = 0; load < 5; load++) {
      const q = new LineQueue(store); // fresh page, same tab session
      q.ingest(lines, 3); // server beat unchanged between refreshes
      drain(q, starts);
    }
    expect(starts.get('u-d1-b3-0')).toBe(1);
    expect([...starts.values()].every((n) => n === 1)).toBe(true);
  });

  it('duplicate polls, resync and toggle re-claims start audio once', () => {
    const store = memoryStore();
    const q = new LineQueue(store);
    const starts = new Map<string, number>();
    const lines = Array.from({ length: 12 }, (_, i) => line(i + 1));
    q.ingest(lines, 12); drain(q, starts);
    for (let poll = 0; poll < 10; poll++) { q.ingest(lines, 12); drain(q, starts); }
    // Voice toggle / focus-resume re-claim attempts: a second claim
    // on any line always fails, played or not.
    for (const u of lines) { q.claimAudioStart(u); expect(q.claimAudioStart(u)).toBe(false); }
    expect([...starts.values()].every((n) => n === 1)).toBe(true);
  });

  it('new lines after reload still play; played history does not', () => {
    const store = memoryStore();
    const starts = new Map<string, number>();
    const q1 = new LineQueue(store);
    q1.ingest([line(1), line(2)], 2); drain(q1, starts);
    const q2 = new LineQueue(store); // reload, server advanced
    q2.ingest([line(1), line(2), line(3), line(4)], 4); drain(q2, starts);
    expect(starts.get('u-d1-b4-0')).toBe(1);
    expect([...starts.values()].every((n) => n === 1)).toBe(true);
  });

  it('server restart reusing a beat id for a different line still plays it', () => {
    const store = memoryStore();
    const starts = new Map<string, number>();
    const q1 = new LineQueue(store);
    q1.ingest([line(3, 'Too much salad makes tummy mad though')], 3); drain(q1, starts);
    const q2 = new LineQueue(store);
    q2.ingest([line(3, 'A brand new line after restart')], 3); drain(q2, starts);
    expect(starts.get('u-d1-b3-0')).toBe(2); // two different lines, once each
  });

  it('40-turn session with polls/reloads/focus churn: one start per id', () => {
    const store = memoryStore();
    const starts = new Map<string, number>();
    let q = new LineQueue(store);
    const all: Utterance[] = [];
    for (let beat = 1; beat <= 40; beat++) {
      all.push(line(beat));
      q.ingest(all, beat); drain(q, starts);
      q.ingest(all, beat); drain(q, starts); // duplicate poll
      if (beat % 7 === 0) { q = new LineQueue(store); q.ingest(all, beat); drain(q, starts); }
      if (beat % 5 === 0) for (const u of all) q.claimAudioStart(u); // toggle storm
    }
    expect(starts.size).toBeGreaterThanOrEqual(35);
    expect([...starts.values()].every((n) => n === 1)).toBe(true);
  });
});
