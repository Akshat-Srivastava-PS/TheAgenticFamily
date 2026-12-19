import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seedState } from '../engine/seed.js';
import type { FamilyState } from '../engine/types.js';

/** SQLite persistence via Node's built-in node:sqlite — zero native deps. */
export class FamilyDb {
  private db: DatabaseSync;
  constructor(path = process.env.DB_PATH ?? './data/family.db') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS ledger (id TEXT PRIMARY KEY, day INTEGER, label TEXT, amount INTEGER, category TEXT);
      CREATE INDEX IF NOT EXISTS idx_ledger_day ON ledger(day);
    `);
  }
  load(): FamilyState {
    const row = this.db.prepare('SELECT value FROM state WHERE key = ?').get('family') as { value: string } | undefined;
    if (row) return JSON.parse(row.value) as FamilyState;
    const seeded = seedState();
    this.save(seeded);
    return seeded;
  }
  save(state: FamilyState): void {
    this.db.prepare('INSERT INTO state(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run('family', JSON.stringify(state));
    const insert = this.db.prepare('INSERT OR IGNORE INTO ledger(id, day, label, amount, category) VALUES(?,?,?,?,?)');
    for (const e of state.economy.ledger) insert.run(e.id, e.day, e.label, e.amount, e.category);
  }
}
