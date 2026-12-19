import { describe, expect, it } from 'vitest';
import {
  NATURAL_PAUSE_MS, nextBeatDelayMs, resyncDropCount, simulateSyncPipeline,
} from '../src/engine/playback.js';

describe('text/voice synchronization', () => {
  it('bubble timing stays locked to audio start/end over 20 turns, no drift', () => {
    // Varied audio lengths + synthesis latencies, server turn ~5s.
    const turns = Array.from({ length: 20 }, (_, i) => ({
      audioSeconds: 3 + ((i * 7) % 5), // 3..7s
      synthesisSeconds: 0.4 + ((i * 3) % 4) * 0.5, // 0.4..1.9s
    }));
    const { bubbleStarts, audioStarts, maxDriftSeconds } =
      simulateSyncPipeline(turns, 5);
    expect(maxDriftSeconds).toBe(0); // bubble == audio start, always
    for (let i = 1; i < turns.length; i++) {
      const prevEnd = audioStarts[i - 1] + turns[i - 1].audioSeconds;
      // Next line only after previous audio ends + natural pause.
      expect(audioStarts[i]).toBeGreaterThanOrEqual(prevEnd + NATURAL_PAUSE_MS / 1000 - 1e-9);
      expect(bubbleStarts[i]).toBe(audioStarts[i]);
    }
    // No cumulative text-ahead drift: last bubble is not ahead of voice.
    expect(bubbleStarts[19]).toBe(audioStarts[19]);
  });

  it('server cadence accounts for synthesis + audio duration', () => {
    const line = [{ original: 'one two three four five six seven eight nine ten eleven' }];
    const noSynth = nextBeatDelayMs(line, { maxBeatSeconds: 40, generationLeadMs: 1000 });
    const withSynth = nextBeatDelayMs(line, {
      maxBeatSeconds: 40, generationLeadMs: 1000, synthesisLeadMs: 2000,
    });
    // Synthesis lead pulls generation earlier so voice is ready when
    // the current audio ends — text never waits on, or outruns, voice.
    expect(withSynth).toBeLessThan(noSynth);
    expect(noSynth - withSynth).toBe(2000);
    // Floor still respected (quota): never faster than min delay.
    const tiny = nextBeatDelayMs([{ original: 'hi' }], {
      maxBeatSeconds: 40, generationLeadMs: 8000, synthesisLeadMs: 6000,
    });
    expect(tiny).toBe(3000);
  });

  it('resync rule: healthy queue untouched, stale queue jumps to latest', () => {
    expect(resyncDropCount(0)).toBe(0);
    expect(resyncDropCount(2)).toBe(0);
    expect(resyncDropCount(6)).toBe(0);
    expect(resyncDropCount(7)).toBe(5); // keep newest 2
    expect(resyncDropCount(30)).toBe(28);
  });
});
