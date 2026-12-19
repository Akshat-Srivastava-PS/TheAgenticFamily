import type { AgentId, Lesson, MemoryItem } from './types.js';

/** Episodic memory retrieval: importance × recency decay + emotional salience. */
export function memoryScore(m: MemoryItem, nowSimHours: number): number {
  const ageHours = Math.max(0, nowSimHours - m.createdAt);
  const recency = Math.exp(-ageHours / (24 * 30)); // ~30-day half-life scale
  return m.importance * 0.6 + recency * 0.3 + Math.abs(m.valence) * 0.1;
}

export function retrieveMemories(
  memories: MemoryItem[], agent: AgentId, nowSimHours: number, limit = 5,
): MemoryItem[] {
  return memories
    .filter((m) => m.agent === agent)
    .map((m) => ({ m, s: memoryScore(m, nowSimHours) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.m);
}

/** Prune low-importance, old memories so storage stays bounded over years. */
export function pruneMemories(memories: MemoryItem[], nowSimHours: number, maxPerAgent = 400): MemoryItem[] {
  const byAgent = new Map<AgentId, MemoryItem[]>();
  for (const m of memories) {
    const list = byAgent.get(m.agent) ?? [];
    list.push(m); byAgent.set(m.agent, list);
  }
  const kept: MemoryItem[] = [];
  for (const list of byAgent.values()) {
    kept.push(...list
      .map((m) => ({ m, s: memoryScore(m, nowSimHours) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, maxPerAgent)
      .map((x) => x.m));
  }
  return kept;
}

/** Strengthen a lesson when re-learned; decay all lessons slightly each night. */
export function reinforceLesson(lessons: Lesson[], agent: AgentId, day: number, text: string): Lesson[] {
  const existing = lessons.find((l) => l.agent === agent && l.text === text);
  if (existing) {
    existing.strength = Math.min(1, existing.strength + 0.15);
    return lessons;
  }
  return [...lessons, { id: `lesson-${agent}-${day}-${lessons.length}`, agent, day, text, strength: 0.4 }];
}

export function decayLessons(lessons: Lesson[], rate = 0.995): Lesson[] {
  return lessons
    .map((l) => ({ ...l, strength: l.strength * rate }))
    .filter((l) => l.strength > 0.05);
}
