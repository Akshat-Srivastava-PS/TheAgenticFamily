import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import { seedState } from '../engine/seed.js';
import type { FamilyState } from '../engine/types.js';
import type { FamilyDb } from './db.js'; // type-only: node:sqlite stays out of test bundles

/**
 * Durable state store. Render's free disk is ephemeral — SQLite state
 * resets on every restart/redeploy (world back to Day 1, Mike's age
 * reset). With DATABASE_URL set, the full sim state (day, life anchor,
 * memories, economy, conversation, events, LLM budget counter) lives
 * in Neon free Postgres as one JSONB row, debounced writes, loaded on
 * boot. Without it, local SQLite exactly as before.
 *
 * The table is agentic_family_state — its own name, so even pointing
 * at an existing database cannot touch another app's tables. Use a
 * dedicated Neon project/database for this app regardless.
 */

export const STATE_TABLE = 'agentic_family_state';
export const STATE_ROW_ID = 'family';
export const STATE_VERSION = 1;
const WRITE_DEBOUNCE_MS = 2_000;

export type PersistenceMode = 'neon' | 'sqlite' | 'sqlite-fallback';

export interface StoreHealth {
  mode: PersistenceMode;
  durable: boolean;
  lastWriteAt: string | null;
  lastError: string | null;
  pendingWrite: boolean;
}

export interface StateStore {
  readonly mode: PersistenceMode;
  load(): Promise<FamilyState>;
  /** Schedule a (debounced, for Neon) persist of the current state. */
  save(state: FamilyState): void;
  /** Write any pending state now (shutdown, tests). */
  flush(): Promise<void>;
  health(): StoreHealth;
}

type SqlFn = NeonQueryFunction<false, false>;

export class NeonStore implements StateStore {
  readonly mode = 'neon' as const;
  private sql: SqlFn;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: FamilyState | null = null;
  private writing: Promise<void> | null = null;
  private lastWriteAt: string | null = null;
  private lastError: string | null = null;

  /** sqlFn injectable for tests; production builds it from DATABASE_URL. */
  constructor(databaseUrl: string, sqlFn?: SqlFn) {
    this.sql = sqlFn ?? neon(databaseUrl);
  }

  async load(): Promise<FamilyState> {
    // Table name is a code constant, never user input.
    await this.sql.query(
      `CREATE TABLE IF NOT EXISTS ${STATE_TABLE} (
        id TEXT PRIMARY KEY,
        version INTEGER NOT NULL,
        state JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const rows = await this.sql.query(
      `SELECT state FROM ${STATE_TABLE} WHERE id = $1`, [STATE_ROW_ID],
    ) as { state: FamilyState }[];
    if (rows.length && rows[0].state) return rows[0].state;
    // Empty DB: seed Day 1 canon and persist it immediately.
    const seeded = seedState();
    await this.writeNow(seeded);
    return seeded;
  }

  save(state: FamilyState): void {
    this.pending = state;
    if (this.timer) return; // coalesce bursts into one write
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, WRITE_DEBOUNCE_MS);
    this.timer.unref?.();
  }

  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.writing) await this.writing;
    if (!this.pending) return;
    const state = this.pending;
    this.pending = null;
    await this.writeNow(state);
    // A save() during the write re-arms pending; drain it too.
    if (this.pending) await this.flush();
  }

  private async writeNow(state: FamilyState): Promise<void> {
    const run = (async () => {
      try {
        await this.sql.query(
          `INSERT INTO ${STATE_TABLE} (id, version, state, updated_at)
           VALUES ($1, $2, $3::jsonb, now())
           ON CONFLICT (id) DO UPDATE
             SET version = EXCLUDED.version, state = EXCLUDED.state, updated_at = now()`,
          [STATE_ROW_ID, STATE_VERSION, JSON.stringify(state)]);
        this.lastWriteAt = new Date().toISOString();
        this.lastError = null;
      } catch (err) {
        // Never crash the living loop on a persistence hiccup; the next
        // save retries with the then-current state. Health shows it.
        this.lastError = (err instanceof Error ? err.message : String(err)).slice(0, 300);
        console.error('neon state write failed:', this.lastError);
      }
    })();
    this.writing = run;
    try { await run; } finally { if (this.writing === run) this.writing = null; }
  }

  health(): StoreHealth {
    return {
      mode: this.mode, durable: true,
      lastWriteAt: this.lastWriteAt, lastError: this.lastError,
      pendingWrite: this.pending !== null,
    };
  }
}

export class SqliteStore implements StateStore {
  readonly mode: PersistenceMode;
  private db: FamilyDb;
  private lastWriteAt: string | null = null;
  private bootError: string | null;

  constructor(mode: PersistenceMode, bootError: string | null, db: FamilyDb) {
    this.mode = mode;
    this.bootError = bootError;
    this.db = db;
  }

  static async create(mode: PersistenceMode = 'sqlite', bootError: string | null = null): Promise<SqliteStore> {
    const { FamilyDb } = await import('./db.js');
    return new SqliteStore(mode, bootError, new FamilyDb());
  }

  async load(): Promise<FamilyState> {
    return this.db.load();
  }

  save(state: FamilyState): void {
    this.db.save(state);
    this.lastWriteAt = new Date().toISOString();
  }

  async flush(): Promise<void> { /* SQLite writes are synchronous. */ }

  health(): StoreHealth {
    return {
      mode: this.mode, durable: false,
      lastWriteAt: this.lastWriteAt, lastError: this.bootError,
      pendingWrite: false,
    };
  }
}

/**
 * Pick the store: Neon when DATABASE_URL is set, SQLite otherwise.
 * If Neon is configured but unreachable at boot, fall back to SQLite
 * (world keeps living; health reports sqlite-fallback + the error)
 * rather than crash-looping the free service.
 */
export async function createStore(
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ store: StateStore; state: FamilyState }> {
  const url = env.DATABASE_URL?.trim();
  if (url) {
    const neonStore = new NeonStore(url);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const state = await neonStore.load();
        return { store: neonStore, state };
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 1_000 * (attempt + 1)));
      }
    }
    const message = (lastErr instanceof Error ? lastErr.message : String(lastErr)).slice(0, 300);
    console.error('DATABASE_URL set but Neon unreachable at boot; SQLite fallback:', message);
    const store = await SqliteStore.create('sqlite-fallback', message);
    return { store, state: await store.load() };
  }
  const store = await SqliteStore.create();
  return { store, state: await store.load() };
}
