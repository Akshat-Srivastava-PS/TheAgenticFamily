import { describe, expect, it } from 'vitest';
import { lineFingerprint } from '../src/engine/tts-text.js';
import { audioCacheKey } from '../src/client/voices.js';
import { LineQueue, lineKey } from '../src/client/queue.js';
import type { Utterance } from '../src/engine/types.js';

describe('stale audio guard (captions advance, audio must too)', () => {
  it('fingerprint is stable for identical line inputs', () => {
    expect(lineFingerprint('viv', 'Dinner is ready', 2, 'warm'))
      .toBe(lineFingerprint('viv', 'Dinner is ready', 2, 'warm'));
  });
  it('fingerprint changes with text, speaker, age bucket and mood', () => {
    const base = lineFingerprint('viv', 'Dinner is ready', 2, 'warm');
    expect(lineFingerprint('viv', 'Bath time now', 2, 'warm')).not.toBe(base);
    expect(lineFingerprint('bob', 'Dinner is ready', 2, 'warm')).not.toBe(base);
    expect(lineFingerprint('mike', 'Dinner is ready', 5, 'warm'))
      .not.toBe(lineFingerprint('mike', 'Dinner is ready', 2, 'warm'));
    expect(lineFingerprint('viv', 'Dinner is ready', 2, 'cross')).not.toBe(base);
  });
  it('utterance-id reuse after server restart cannot collide in audio cache', () => {
    // Ephemeral restart resets beat ids: same id, different text.
    const before: Utterance = { id: 'u-d1-b3-0', speaker: 'mike', original: 'Too much salad', hour: 19, room: 'kitchen', beat: 3 } as Utterance;
    const after: Utterance = { ...before, original: 'Rocket goes up now' };
    expect(lineKey(before)).not.toBe(lineKey(after));
    expect(audioCacheKey('mike', before.original, 2))
      .not.toBe(audioCacheKey('mike', after.original, 2));
    const q = new LineQueue({ load: () => [], save: () => {} });
    q.ingest([before], 3);
    expect(q.claimAudioStart(before)).toBe(true);
    q.ingest([after], 3);
    expect(q.claimAudioStart(after)).toBe(true); // new text still plays
    expect(q.claimAudioStart(after)).toBe(false); // but only once
  });
});

describe('cache epoch flushing', () => {
  it('audio cache key carries an epoch prefix before the fingerprint', () => {
    const k = audioCacheKey('viv', 'Hello there', 2);
    expect(k).toContain(':');
    expect(k.split(':').pop()).toBe(lineFingerprint('viv', 'Hello there', 2, ''));
  });
});
