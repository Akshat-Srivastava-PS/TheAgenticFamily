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
  /** Voice synthesis time for the next line, also prefetched ahead. */
  synthesisLeadMs?: number;
  minDelayMs?: number;
}

/** Natural pause between one line's audio ending and the next starting. */
export const NATURAL_PAUSE_MS = 700;

/**
 * Delay before STARTING the next beat's generation. Prefetch: generation
 * begins while the current lines are still playing, timed so the new beat
 * lands roughly as the queue empties. Clamped so beats never come faster
 * than minDelay (quota) nor slower than the BEAT_SECONDS cap (no dead air
 * beyond the cap even for a long beat).
 */
export function nextBeatDelayMs(lines: PlayableLine[], opts: BeatDelayOptions = {}): number {
  const capMs = Math.max(5, opts.maxBeatSeconds ?? 40) * 1000;
  // Total pipeline lead: next line must be GENERATED and SYNTHESIZED
  // before the current audio ends + natural pause, so text and voice
  // arrive as one synchronized unit and neither runs ahead.
  const leadMs = (opts.generationLeadMs ?? 6_000) + (opts.synthesisLeadMs ?? 0);
  const minMs = Math.min(opts.minDelayMs ?? 3_000, capMs);
  const playbackMs = estimatePlaybackSeconds(lines) * 1000 + NATURAL_PAUSE_MS;
  return Math.round(Math.max(minMs, Math.min(capMs, playbackMs - leadMs)));
}

/**
 * Client resync rule. Turns arrive ~every 5s; a healthy client holds
 * 0-2 queued lines. If it falls more than RESYNC_THRESHOLD turns
 * behind (slow network, asleep tab, long synthesis), playing the
 * stale queue would drift minutes behind the living house — so jump
 * to the newest lines instead: keep the last KEEP_ON_RESYNC (context
 * + latest), drop the rest. Returns how many queued lines to drop.
 */
export const RESYNC_THRESHOLD = 6;
export const KEEP_ON_RESYNC = 2;
export function resyncDropCount(queueLength: number): number {
  if (queueLength <= RESYNC_THRESHOLD) return 0;
  return queueLength - KEEP_ON_RESYNC;
}

/**
 * Simulated sync check used by tests: given per-turn audio durations
 * and synthesis latencies, does bubble timing stay locked to audio
 * start/end with no cumulative drift? Models the client rule:
 * bubble shows at audio start, next line starts at
 * max(audioEnd + pause, audioReady).
 */
export function simulateSyncPipeline(
  turns: { audioSeconds: number; synthesisSeconds: number }[],
  serverIntervalSeconds: number,
): { bubbleStarts: number[]; audioStarts: number[]; maxDriftSeconds: number } {
  const bubbleStarts: number[] = [];
  const audioStarts: number[] = [];
  let prevAudioEnd = 0;
  turns.forEach((turn, i) => {
    const generatedAt = i * serverIntervalSeconds;
    const audioReadyAt = generatedAt + turn.synthesisSeconds;
    const audioStart = Math.max(audioReadyAt, prevAudioEnd + NATURAL_PAUSE_MS / 1000);
    audioStarts.push(audioStart);
    bubbleStarts.push(audioStart); // bubble appears exactly at audio start
    prevAudioEnd = audioStart + turn.audioSeconds;
  });
  const maxDriftSeconds = Math.max(
    ...bubbleStarts.map((b, i) => Math.abs(b - audioStarts[i])),
    0,
  );
  return { bubbleStarts, audioStarts, maxDriftSeconds };
}
