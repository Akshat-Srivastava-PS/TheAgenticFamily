import type { FamilyState, LlmBudgetState } from './types.js';

/**
 * Beat budget: the Cloudflare Workers AI free pool is 10,000 neurons/day
 * ACCOUNT-WIDE (shared with LiquidCrypt's copilot), resetting 00:00 UTC
 * (7 PM ET). At ~13 neurons/LLM call that is ~770 calls/day for the whole
 * account. Continuous beats would burn it in hours, so:
 *
 *  - Watched (a viewer polled /api/home recently): full cadence.
 *  - Unwatched: beats slow to UNWATCHED_BEAT_SECONDS (default 300s).
 *    288 beats/day worst case, and the daily cap below still applies, so
 *    an unwatched day costs at most the cap — in practice the cap is
 *    reached only if someone watched for a long stretch earlier.
 *  - Daily cap: at most LLM_DAILY_CALL_BUDGET LLM calls per UTC day
 *    (default 600 ≈ 7,800 neurons, leaving ~2,200 for LiquidCrypt).
 *    Every attempt counts, including the one rejection retry — retries
 *    burn neurons too. After the cap: mock beats, slow cadence.
 *  - Circuit breaker: a 429 quota error stops ALL LLM attempts until
 *    the next UTC midnight. No retry burn against a dead pool.
 *
 * The counter + breaker live in FamilyState, so they persist with the
 * rest of the world (Neon/SQLite) across restarts.
 */

export const DEFAULT_DAILY_CALL_BUDGET = 600;
export const DEFAULT_UNWATCHED_BEAT_SECONDS = 300;
export const DEFAULT_WATCHED_WINDOW_SECONDS = 90;
/** Watched but LLM unavailable (cap/circuit): mock still lives, slower. */
export const MOCK_WATCHED_BEAT_SECONDS = 60;

export interface BudgetConfig {
  dailyCallBudget: number;
  unwatchedBeatSeconds: number;
  watchedWindowSeconds: number;
}

export function budgetConfigFromEnv(env: NodeJS.ProcessEnv = process.env): BudgetConfig {
  const num = (v: string | undefined, fallback: number, lo: number, hi: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
  };
  return {
    dailyCallBudget: num(env.LLM_DAILY_CALL_BUDGET, DEFAULT_DAILY_CALL_BUDGET, 0, 100_000),
    unwatchedBeatSeconds: num(env.UNWATCHED_BEAT_SECONDS, DEFAULT_UNWATCHED_BEAT_SECONDS, 30, 3600),
    watchedWindowSeconds: num(env.WATCHED_WINDOW_SECONDS, DEFAULT_WATCHED_WINDOW_SECONDS, 10, 3600),
  };
}

export function utcDayKey(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** Next 00:00 UTC after nowMs — when the Cloudflare pool refills. */
export function nextUtcMidnightMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

/** Fill/reset budget state for the current UTC day. Mutates state. */
export function ensureBudget(state: FamilyState, nowMs: number): LlmBudgetState {
  const today = utcDayKey(nowMs);
  state.llmBudget ??= { utcDay: today, llmCallsUsed: 0, circuitOpenUntil: null, lastQuotaError: null };
  const b = state.llmBudget;
  if (b.utcDay !== today) {
    b.utcDay = today;
    b.llmCallsUsed = 0;
  }
  if (b.circuitOpenUntil && Date.parse(b.circuitOpenUntil) <= nowMs) {
    b.circuitOpenUntil = null;
  }
  return b;
}

export type LlmGateReason = 'ok' | 'budget-exhausted' | 'circuit-open';

export interface LlmGate {
  allowed: boolean;
  reason: LlmGateReason;
  used: number;
  budget: number;
  remaining: number;
  circuitOpenUntil: string | null;
  resetsAt: string;
}

/** May we spend an LLM call right now? (Does not consume budget.) */
export function llmGate(state: FamilyState, nowMs: number, dailyCallBudget: number): LlmGate {
  const b = ensureBudget(state, nowMs);
  const remaining = Math.max(0, dailyCallBudget - b.llmCallsUsed);
  const base = {
    used: b.llmCallsUsed, budget: dailyCallBudget, remaining,
    circuitOpenUntil: b.circuitOpenUntil,
    resetsAt: new Date(nextUtcMidnightMs(nowMs)).toISOString(),
  };
  if (b.circuitOpenUntil) return { ...base, allowed: false, reason: 'circuit-open' };
  if (remaining <= 0) return { ...base, allowed: false, reason: 'budget-exhausted' };
  return { ...base, allowed: true, reason: 'ok' };
}

/** Consume one LLM call from today's budget. Call before each attempt. */
export function recordLlmCall(state: FamilyState, nowMs: number): void {
  ensureBudget(state, nowMs).llmCallsUsed += 1;
}

/** Is this provider error the daily-quota wall (vs a transient failure)? */
export function isQuotaError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /\b429\b|used up your daily free allocation|daily free allocation|neurons/i.test(message);
}

/** Trip the breaker: no LLM attempts until the pool resets at 00:00 UTC. */
export function tripCircuit(state: FamilyState, nowMs: number, error: string | null): string {
  const b = ensureBudget(state, nowMs);
  b.circuitOpenUntil = new Date(nextUtcMidnightMs(nowMs)).toISOString();
  b.lastQuotaError = error?.slice(0, 300) ?? null;
  return b.circuitOpenUntil;
}

export function isWatched(lastViewerPollMs: number | null, nowMs: number, windowSeconds: number): boolean {
  return lastViewerPollMs !== null && nowMs - lastViewerPollMs <= windowSeconds * 1000;
}

/**
 * Delay before the next beat given viewer + budget state. Watched with
 * LLM available keeps the natural playback-paced delay; unwatched slows
 * to the unwatched cadence; watched on mock (cap/circuit) slows to a
 * still-living minute so mock lines don't churn.
 */
export function beatDelayMs(opts: {
  naturalDelayMs: number;
  watched: boolean;
  llmAllowed: boolean;
  unwatchedBeatSeconds: number;
}): number {
  if (!opts.watched) return Math.max(opts.naturalDelayMs, opts.unwatchedBeatSeconds * 1000);
  if (!opts.llmAllowed) return Math.max(opts.naturalDelayMs, MOCK_WATCHED_BEAT_SECONDS * 1000);
  return opts.naturalDelayMs;
}

export function budgetHealth(state: FamilyState, nowMs: number, cfg: BudgetConfig) {
  const gate = llmGate(state, nowMs, cfg.dailyCallBudget);
  return {
    utcDay: state.llmBudget?.utcDay ?? utcDayKey(nowMs),
    llmCallsUsed: gate.used,
    dailyCallBudget: gate.budget,
    remaining: gate.remaining,
    llmAllowed: gate.allowed,
    gateReason: gate.reason,
    circuitOpen: gate.reason === 'circuit-open',
    circuitOpenUntil: gate.circuitOpenUntil,
    lastQuotaError: state.llmBudget?.lastQuotaError ?? null,
    resetsAt: gate.resetsAt,
    unwatchedBeatSeconds: cfg.unwatchedBeatSeconds,
  };
}
