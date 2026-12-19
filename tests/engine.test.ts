import { describe, expect, it } from 'vitest';
import { seedState } from '../src/engine/seed.js';
import { advanceDay, advanceHour } from '../src/engine/simulation.js';

describe('seed canon', () => {
  it('matches Day 1: The Day the Rocket Went Up', () => {
    const s = seedState();
    expect(s.days[0].title).toBe('The Day the Rocket Went Up');
    expect(s.warmth).toBe(86);
    expect(s.tension).toBe(26);
    expect(s.lexicon.map((l) => l.word)).toEqual(['sweetheart', 'zoom-rocket', 'Box City']);
    expect(s.agents.mike.ageYears).toBe(2);
  });
});

describe('simulation', () => {
  it('advances a day, ages Mike by one day, and learns', async () => {
    const s = seedState();
    const lessonsBefore = s.lessons.length;
    await advanceDay(s);
    expect(s.day).toBe(2);
    expect(s.agents.mike.ageYears).toBeCloseTo(2 + 1 / 365, 4);
    expect(s.days.length).toBe(2);
    expect(s.memories.length).toBeGreaterThan(3);
    expect(s.lessons.length).toBeGreaterThanOrEqual(lessonsBefore);
    expect(s.economy.ledger.length).toBeGreaterThan(1);
  });

  it('consumes queued god-mode events', async () => {
    const s = seedState();
    s.queuedEvents.push('Dadi visits for a week');
    await advanceDay(s);
    expect(s.queuedEvents).toEqual([]);
    expect(s.days[1].title).toContain('Dadi visits');
  });

  it('advances hours and produces dialogue in waking hours', async () => {
    const s = seedState();
    s.hour = 10;
    const lines = await advanceHour(s);
    expect(s.hour).toBe(11);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines[0].translation.length).toBeGreaterThan(0);
  });

  it('is deterministic in mock mode', async () => {
    const a = seedState(); const b = seedState();
    await advanceDay(a); await advanceDay(b);
    expect(a.economy.balance).toBe(b.economy.balance);
    expect(a.days[1].title).toBe(b.days[1].title);
  });
});
