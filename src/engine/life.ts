import type { AgentId, FamilyState } from './types.js';

const AGENT_IDS: AgentId[] = ['viv', 'bob', 'mike'];
const YEAR_MS = 365 * 86400 * 1000;

/**
 * Real-time aging anchored to the wall clock. The anchor (ages at a
 * known instant) is persisted with the world, so Mike's age is derived
 * from real elapsed time and survives restarts, redeploys and downtime:
 * one real day = one day of his life, whether the server was up or not.
 */
export function ensureLifeAnchor(state: FamilyState, nowMs: number): void {
  if (state.lifeAnchor) return;
  state.lifeAnchor = {
    anchorMs: nowMs,
    ages: {
      viv: state.agents.viv.ageYears,
      bob: state.agents.bob.ageYears,
      mike: state.agents.mike.ageYears,
    },
    day: state.day,
  };
}

/** Re-derive every agent's age from the anchor at nowMs. */
export function syncAgesFromAnchor(state: FamilyState, nowMs: number): void {
  ensureLifeAnchor(state, nowMs);
  const anchor = state.lifeAnchor!;
  const elapsedYears = Math.max(0, nowMs - anchor.anchorMs) / YEAR_MS;
  for (const id of AGENT_IDS) {
    state.agents[id].ageYears = Math.round((anchor.ages[id] + elapsedYears) * 1e8) / 1e8;
  }
}

/**
 * Move the anchor to now with the current ages — after a manual
 * time-skip (god-mode +1 day) so the skip is not reverted by the sync.
 */
export function reanchorLife(state: FamilyState, nowMs: number): void {
  state.lifeAnchor = {
    anchorMs: nowMs,
    ages: {
      viv: state.agents.viv.ageYears,
      bob: state.agents.bob.ageYears,
      mike: state.agents.mike.ageYears,
    },
    day: state.day,
  };
}
