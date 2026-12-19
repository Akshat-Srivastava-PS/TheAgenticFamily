import { describe, expect, it } from 'vitest';
import { economyTick, houseGoalProgress } from '../src/engine/economy.js';
import { memoryScore, pruneMemories, retrieveMemories } from '../src/engine/memory.js';
import { seedState } from '../src/engine/seed.js';
import { rng } from '../src/engine/simulation.js';

describe('economy', () => {
  it('applies income, costs and house-fund sweep', () => {
    const s = seedState();
    const before = s.economy.balance;
    const entries = economyTick(s.economy, 2, rng(42));
    expect(entries.some((e) => e.category === 'income')).toBe(true);
    expect(entries.some((e) => e.category === 'savings')).toBe(true);
    expect(s.economy.balance).not.toBe(before);
    expect(houseGoalProgress(s.economy)).toBeGreaterThanOrEqual(5);
  });
});

describe('memory', () => {
  it('retrieves important recent memories first', () => {
    const s = seedState();
    const top = retrieveMemories(s.memories, 'mike', 48, 1);
    expect(top[0].text).toContain('rocket');
  });
  it('scores decay with age', () => {
    const m = seedState().memories[0];
    expect(memoryScore(m, 24)).toBeGreaterThan(memoryScore(m, 24 * 90));
  });
  it('prunes to a bounded size', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      id: `m${i}`, agent: 'viv' as const, day: i, text: `memory ${i}`,
      importance: Math.random(), valence: 0, createdAt: i * 24,
    }));
    expect(pruneMemories(many, 1000 * 24, 400).length).toBe(400);
  });
});
