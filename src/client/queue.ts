import { resyncDropCount } from '../engine/playback.js';
import type { Utterance } from '../engine/types.js';

/**
 * Playback queue with hard exactly-once guarantees.
 *
 * Replay audit (2026-12-18, "Too much salad…" heard repeatedly while
 * server state showed the line once): the in-memory gatekeeper reset
 * on every page load, and first-ingest deliberately plays the
 * freshest beat — so each refresh/hard-refresh (or second tab load)
 * replayed the current line audibly. Reproduced headlessly: 3 loads
 * with an unchanged server beat = 3 audio starts for one utterance.
 *
 * Fix: audio starts are persisted in sessionStorage BEFORE playback,
 * so reloads in the same tab session can never replay a recent line,
 * and ingest skips already-played lines entirely. The key includes a
 * text fingerprint: if the ephemeral server restarts and reuses a
 * beat id for a DIFFERENT line, the new line still plays.
 */
export const lineKey = (u: Utterance): string =>
  `${u.id ?? `${u.speaker}|${u.hour}|${u.room}`}|${u.original}`;

export interface PlayedStore {
  load(): string[];
  save(keys: string[]): void;
}

// Versioned by build id: every deploy flushes the played-set, so a
// stale guard from an old build can never swallow/replay lines.
const BUILD_EPOCH = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
const STORE_KEY = `agentic-family-played-lines:${BUILD_EPOCH}`;
const STORE_MAX = 300;

export function sessionPlayedStore(): PlayedStore {
  return {
    load() {
      try {
        // Flush played-sets from older builds (and the legacy key).
        for (let i = sessionStorage.length - 1; i >= 0; i--) {
          const k = sessionStorage.key(i);
          if (k && k.startsWith('agentic-family-played-lines') && k !== STORE_KEY) {
            sessionStorage.removeItem(k);
          }
        }
        const raw = sessionStorage.getItem(STORE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
      } catch { return []; }
    },
    save(keys) {
      try { sessionStorage.setItem(STORE_KEY, JSON.stringify(keys.slice(-STORE_MAX))); }
      catch { /* private mode: in-memory guard still applies */ }
    },
  };
}

export class LineQueue {
  private seen = new Set<string>();
  private audioStarted = new Set<string>();
  private playedOrder: string[] = [];
  private queue: Utterance[] = [];
  private firstIngest = true;
  private store: PlayedStore;

  constructor(store: PlayedStore = sessionPlayedStore()) {
    this.store = store;
    for (const k of store.load()) {
      this.audioStarted.add(k);
      this.playedOrder.push(k);
    }
  }

  get length(): number { return this.queue.length; }
  peek(): Utterance[] { return [...this.queue]; }
  hasSeen(u: Utterance): boolean { return this.seen.has(lineKey(u)); }

  /**
   * Ingest the full known line list from a poll. Only never-seen,
   * never-played lines queue. On first ingest only the freshest
   * unplayed beat plays (not history, never a replay). Returns how
   * many lines were dropped by resync.
   */
  ingest(lines: Utterance[], currentBeat?: number): number {
    if (this.firstIngest) {
      // Only the current beat's line may play on load, and only if
      // never played — otherwise silence until the next beat. (An
      // unplayed-history fallback would walk backwards through old
      // lines on successive reloads: replay by another name.)
      const fresh = lines.filter(
        (u) => u.beat !== undefined && u.beat === currentBeat
          && !this.audioStarted.has(lineKey(u)));
      const toPlay = fresh.slice(-1);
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
      if (!this.audioStarted.has(k)) this.queue.push(u);
    }
    const drop = resyncDropCount(this.queue.length);
    if (drop > 0) this.queue.splice(0, drop);
    return drop;
  }

  next(): Utterance | undefined {
    return this.queue.shift();
  }

  /**
   * Claim the one audio start for a line — persisted before playback
   * so no reload, toggle, resync, focus-resume or stale async path
   * can ever start it again in this tab session.
   */
  claimAudioStart(u: Utterance): boolean {
    const k = lineKey(u);
    if (this.audioStarted.has(k)) return false;
    this.audioStarted.add(k);
    this.playedOrder.push(k);
    this.store.save(this.playedOrder);
    return true;
  }

  audioAlreadyStarted(u: Utterance): boolean {
    return this.audioStarted.has(lineKey(u));
  }
}
