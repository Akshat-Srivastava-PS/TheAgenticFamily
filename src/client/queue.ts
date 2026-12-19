import { resyncDropCount } from '../engine/playback.js';
import type { Utterance } from '../engine/types.js';

/**
 * Playback queue with hard exactly-once guarantees.
 *
 * Perceived repetition audit: a line could be heard again when voices
 * were toggled on mid-line (the current line's audio restarted), when
 * overlapping polls resolved out of order, or after a resync/refresh.
 * This queue is the single gatekeeper: an utterance id is ingested
 * once, queued once, and its audio may start once — ever, for the
 * life of the page. Dropped-on-resync lines stay seen, so a later
 * poll can never resurrect them.
 */
export const lineKey = (u: Utterance): string =>
  u.id ?? `${u.speaker}|${u.hour}|${u.room}|${u.original}`;

export class LineQueue {
  private seen = new Set<string>();
  private audioStarted = new Set<string>();
  private queue: Utterance[] = [];
  private firstIngest = true;

  get length(): number { return this.queue.length; }
  peek(): Utterance[] { return [...this.queue]; }
  hasSeen(u: Utterance): boolean { return this.seen.has(lineKey(u)); }

  /**
   * Ingest the full known line list from a poll. Only never-seen
   * lines queue. On first ingest only the freshest beat plays (not
   * history). Returns how many lines were dropped by resync.
   */
  ingest(lines: Utterance[], currentBeat?: number): number {
    if (this.firstIngest) {
      const fresh = lines.filter(
        (u) => u.beat !== undefined && u.beat === currentBeat);
      const toPlay = fresh.length ? fresh.slice(-1) : lines.slice(-1);
      const playKeys = new Set(toPlay.map(lineKey));
      for (const u of lines) {
        const k = lineKey(u);
        if (this.seen.has(k)) continue;
        this.seen.add(k);
        if (playKeys.has(k)) this.queue.push(u);
      }
      this.firstIngest = false;
      return 0;
    }
    for (const u of lines) {
      const k = lineKey(u);
      if (this.seen.has(k)) continue;
      this.seen.add(k);
      this.queue.push(u);
    }
    const drop = resyncDropCount(this.queue.length);
    if (drop > 0) this.queue.splice(0, drop);
    return drop;
  }

  next(): Utterance | undefined {
    return this.queue.shift();
  }

  /**
   * Claim the one audio start for a line. Returns false when this
   * line's audio already started (toggle-on replay, double start,
   * stale async completion) — caller must not play it again.
   */
  claimAudioStart(u: Utterance): boolean {
    const k = lineKey(u);
    if (this.audioStarted.has(k)) return false;
    this.audioStarted.add(k);
    return true;
  }

  audioAlreadyStarted(u: Utterance): boolean {
    return this.audioStarted.has(lineKey(u));
  }
}
