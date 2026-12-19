/**
 * Shared playback timing: how long a beat's lines take to speak/show, and
 * when the server should generate the next beat so fresh lines arrive just
 * as the current ones finish — continuous turn-by-turn flow, no dead air.
 * Pure functions, used by server scheduler, client queue, and tests.
 */

export interface PlayableLine { original: string; speaker?: string }

/** Seconds one line occupies on screen / in voice (~2.2 words/sec + gap). */
export function linePlaybackSeconds(line: PlayableLine): number {
  const words = Math.max(1, line.original.trim().split(/\s+/).filter(Boolean).length);
  return words / 2.2 + 1.2;
}

export function estimatePlaybackSeconds(lines: PlayableLine[]): number {
  if (!lines.length) return 0;
  return lines.reduce((sum, l) => sum + linePlaybackSeconds(l), 0);
}

export interface BeatDelayOptions {
  /** Hard cap / idle ceiling in seconds (BEAT_SECONDS env). Default 40. */
  maxBeatSeconds?: number;
  /** Start generating this many ms before playback ends (prefetch lead). */
  generationLeadMs?: number;
  minDelayMs?: number;
}

/**
 * Delay before STARTING the next beat's generation. Prefetch: generation
 * begins while the current lines are still playing, timed so the new beat
 * lands roughly as the queue empties. Clamped so beats never come faster
 * than minDelay (quota) nor slower than the BEAT_SECONDS cap (no dead air
 * beyond the cap even for a long beat).
 */
export function nextBeatDelayMs(lines: PlayableLine[], opts: BeatDelayOptions = {}): number {
  const capMs = Math.max(5, opts.maxBeatSeconds ?? 40) * 1000;
  const leadMs = opts.generationLeadMs ?? 6_000;
  const minMs = Math.min(opts.minDelayMs ?? 3_000, capMs);
  const playbackMs = estimatePlaybackSeconds(lines) * 1000;
  return Math.round(Math.max(minMs, Math.min(capMs, playbackMs - leadMs)));
}
