import { ensureStateShape, generateBeat, pruneState, recentUtterances } from './beat.js';
import { budgetConfigFromEnv, isQuotaError, llmGate, recordLlmCall, tripCircuit } from './budget.js';
import { economyTick, formatINR, houseGoalProgress } from './economy.js';
import { activeEventsOf, constrainMoves, eventPromptBlock } from './events.js';
import { getProvider, type LlmProvider } from './llm.js';
import { decayLessons, pruneMemories, reinforceLesson, retrieveMemories } from './memory.js';
import type { AgentId, FamilyState, Room, Utterance } from './types.js';

/** Deterministic seeded RNG so days are reproducible and testable. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const pick = <T,>(r: () => number, arr: T[]): T => arr[Math.floor(r() * arr.length)];
const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));

const ROOM_BY_HOUR: Record<number, Record<AgentId, Room>> = {
  6: { viv: 'kitchen', bob: 'bedroom', mike: 'kids' },
  8: { viv: 'outside', bob: 'living', mike: 'kids' },
  13: { viv: 'outside', bob: 'kitchen', mike: 'living' },
  17: { viv: 'garden', bob: 'living', mike: 'garden' },
  19: { viv: 'kitchen', bob: 'living', mike: 'living' },
  21: { viv: 'living', bob: 'living', mike: 'kids' },
  22: { viv: 'bedroom', bob: 'bedroom', mike: 'kids' },
};

const WEATHERS = ['clear', 'sunny', 'cloudy', 'light rain', 'heavy rain', 'breezy', 'humid', 'cool evening'];

/** Perceive → think → plan: update needs, room, thought, plan for one hour. */
export function agentTick(state: FamilyState, r: () => number): void {
  const rooms = constrainMoves(state, { ...(ROOM_BY_HOUR[state.hour] ?? ROOM_BY_HOUR[19]) });
  for (const agent of Object.values(state.agents)) {
    agent.room = rooms[agent.id] ?? agent.room;
    const sleeping = state.hour >= 22 || state.hour < 6;
    agent.needs.energy = clamp(agent.needs.energy + (sleeping ? 9 : -4 - r() * 3));
    agent.needs.hunger = clamp(agent.needs.hunger + (state.hour % 6 === 0 ? -35 : 5));
    agent.needs.affection = clamp(agent.needs.affection + (state.warmth > 70 ? 2 : -3));
    agent.needs.fun = clamp(agent.needs.fun + (agent.id === 'mike' ? -2 : r() > 0.7 ? 4 : -3));
    const memories = retrieveMemories(state.memories, agent.id, state.day * 24 + state.hour, 1);
    const moneyNote = state.economy.balance < 100000
      ? ` Money is tight (${formatINR(state.economy.balance)}); be careful this month.` : '';
    agent.thought = sleeping
      ? 'Dreaming…'
      : `${memories[0] ? `Still thinking: ${memories[0].text}` : 'A quiet hour.'}${moneyNote}`;
    agent.plan = sleeping ? 'Sleep.' : agent.plan;
    agent.mood = agent.needs.energy < 25 ? 'sleepy'
      : state.tension > 55 ? 'tense' : state.warmth > 75 ? 'warm' : 'steady';
  }
}

interface Line { original: string; translation: string; language: string }
const LINES: Record<string, Line[]> = {
  morning: [
    { original: 'Tea is ready, wake up!', translation: 'Tea is ready, wake up!', language: 'English' },
    { original: 'Five more minutes, Viv. The bed has custody.', translation: 'Five more minutes, Viv. The bed has custody.', language: 'English' },
    { original: 'Mama, where is the rocket?', translation: 'Mama, where is the rocket?', language: 'English' },
  ],
  friction: [
    { original: 'You were on calls all evening. The boxes, the biscuits — all me.', translation: 'You were on calls all evening. The boxes, the biscuits — all me.', language: 'English' },
    { original: 'I know. Sorry. Tonight I clear, you rest — promise.', translation: 'I know. Sorry. Tonight I clear, you rest — promise.', language: 'English' },
    { original: 'Blue cup! My blue cup!', translation: 'Blue cup! My blue cup!', language: 'English' },
    { original: 'Seen the budget? Let us be careful this month.', translation: 'Seen the budget? Let us be careful this month.', language: 'English' },
  ],
  affection: [
    { original: 'Little one, come here, let us hear a story.', translation: 'Little one, come here, let us hear a story.', language: 'English' },
    { original: 'Your painting corner looks like a tiny sunrise.', translation: 'Your painting corner looks like a tiny sunrise.', language: 'English' },
    { original: 'Papa, rocket up again!', translation: 'Papa, rocket up again!', language: 'English' },
  ],
  evening: [
    { original: 'Warm lentil rice on the floor cushions, like day one.', translation: 'Warm lentil rice on the floor cushions, like day one.', language: 'English' },
    { original: 'House fund is at ${pct}%. Garden, we are coming.', translation: 'House fund is at ${pct}%. Garden, we are coming.', language: 'English' },
    { original: 'Tomorrow is painting day at school.', translation: 'Tomorrow is painting day at school.', language: 'English' },
  ],
};

/** Act: produce a short exchange. LLM when configured, templates otherwise. */
export async function dialogue(state: FamilyState, r: () => number): Promise<Utterance[]> {
  const provider = getProvider();
  const nowMs = Date.now();
  const dailyCallBudget = budgetConfigFromEnv().dailyCallBudget;
  if (provider.name !== 'mock' && llmGate(state, nowMs, dailyCallBudget).allowed) {
    recordLlmCall(state, nowMs);
    const context = Object.values(state.agents)
      .map((a) => `${a.name} (${a.role}, mood ${a.mood}, thought: ${a.thought})`).join('\n');
    const reply = await provider.complete(
      'You simulate a family of AI agents. Reply ONLY with a JSON array of 3-5 objects: {speaker:"viv"|"bob"|"mike",original,translation,language,thought}. They speak only English; translation is the same as the original and language is always English. Include real friction and affection.',
      `Day ${state.day}, hour ${state.hour}, weather ${state.weather}, warmth ${state.warmth}, tension ${state.tension}.\n${context}\n${eventPromptBlock(state)}Never repeat these recent lines:\n${recentUtterances(state, 12).map((u) => `- ${u.speaker}: ${u.original}`).join('\n')}`,
    );
    if (reply) {
      try {
        const parsed = JSON.parse(reply.replace(/```json|```/g, '')) as Partial<Utterance>[];
        if (Array.isArray(parsed) && parsed.length) {
          return parsed.slice(0, 6).map((u) => ({
            speaker: (u.speaker ?? 'viv') as Utterance['speaker'],
            original: String(u.original ?? ''), translation: String(u.translation ?? ''),
            language: String(u.language ?? 'English'), thought: u.thought,
            room: state.agents[(u.speaker as AgentId) ?? 'viv']?.room ?? 'living', hour: state.hour,
          }));
        }
      } catch { /* fall through to templates */ }
    } else if (isQuotaError(provider.lastError)) {
      tripCircuit(state, nowMs, provider.lastError ?? null);
    }
  }
  const scene = state.hour < 10 ? 'morning' : state.tension > 45 && r() > 0.4 ? 'friction'
    : state.hour >= 18 ? 'evening' : 'affection';
  const speakers: AgentId[] = ['viv', 'bob', 'mike'];
  return [0, 1, 2].map((i) => {
    const line = pick(r, LINES[scene]);
    const speaker = speakers[(Math.floor(r() * 3) + i) % 3];
    return {
      speaker,
      original: line.original.replace('${pct}', String(houseGoalProgress(state.economy))),
      translation: line.translation.replace('${pct}', String(houseGoalProgress(state.economy))), language: line.language,
      thought: state.agents[speaker].thought, room: state.agents[speaker].room, hour: state.hour,
    };
  });
}

/** Reflect + learn: nightly lessons, skill XP, trait drift, relationship updates. */
export function reflect(state: FamilyState, r: () => number): void {
  const argued = state.tension > 45;
  const lessons: [AgentId, string][] = argued
    ? [['bob', 'When Viv goes quiet, help first, joke later.'], ['viv', 'Say the need plainly before it becomes a storm.']]
    : [['viv', 'Small rituals — tea, story, cushions — hold the house together.'], ['bob', 'Play first, then the to-do list feels smaller.']];
  for (const [agent, text] of lessons) state.lessons = reinforceLesson(state.lessons, agent, state.day, text);
  state.lessons = decayLessons(state.lessons);

  for (const agent of Object.values(state.agents)) {
    const skill = pick(r, agent.skills);
    skill.xp += 4 + Math.floor(r() * 6);
    if (skill.xp >= 100) { skill.level += 1; skill.xp -= 100; }
    agent.traits.patience = clamp(agent.traits.patience + (argued ? -0.4 : 0.5));
    agent.traits.warmth = clamp(agent.traits.warmth + (state.warmth > 70 ? 0.4 : -0.3));
    for (const other of Object.keys(agent.relationships)) {
      agent.relationships[other] = clamp(
        agent.relationships[other] + (state.warmth - state.tension) / 50, -100, 100);
    }
    state.memories.push({
      id: `mem-${agent.id}-${state.day}`, agent: agent.id, day: state.day,
      text: `Day ${state.day}: ${state.days[state.days.length - 1]?.title ?? 'an ordinary day'} — mood ${agent.mood}, thought "${agent.thought}"`,
      importance: argued ? 0.75 : 0.5, valence: argued ? -0.4 : 0.5,
      createdAt: state.day * 24 + 22,
    });
  }
  state.memories = pruneMemories(state.memories, state.day * 24);
}

export interface BeatOptions {
  /** Simulated minutes this beat advances the household clock. */
  simMinutes?: number;
  /** Real days of aging this beat represents (Mike ages 1:1 with real time). */
  ageDays?: number;
  provider?: LlmProvider;
  now?: number;
  dailyCallBudget?: number;
}

/**
 * One living beat: generate a new scene (LLM or varied mock), advance the
 * household clock a few simulated minutes, age everyone by the real time
 * the beat represents, and roll the day over (reflection + economy) at
 * midnight. The clock runs slightly accelerated for watchability
 * (default 3 sim-minutes per real minute, so a household day is ~8 real
 * hours) while aging stays exactly 1 day of life per real day.
 */
export async function runBeat(state: FamilyState, opts: BeatOptions = {}): Promise<Utterance[]> {
  ensureStateShape(state);
  if (state.paused) return [];
  const simMinutes = opts.simMinutes ?? 3;
  const ageDays = opts.ageDays ?? 60 / 86400;
  const { lines } = await generateBeat(state, {
    provider: opts.provider, now: opts.now, dailyCallBudget: opts.dailyCallBudget,
  });
  const total = state.hour * 60 + (state.minute ?? 0) + simMinutes;
  if (total >= 24 * 60) {
    const overflow = total - 24 * 60;
    await advanceDay(state, {
      hourAfter: Math.floor(overflow / 60),
      minuteAfter: overflow % 60,
      ageDays,
    });
  } else {
    state.hour = Math.floor(total / 60);
    state.minute = Math.round((total % 60) * 10) / 10;
    ageEveryone(state, ageDays);
  }
  return lines;
}

function ageEveryone(state: FamilyState, ageDays: number): void {
  for (const a of Object.values(state.agents)) {
    a.ageYears = Math.round((a.ageYears + ageDays / 365) * 1e8) / 1e8;
  }
}

/** Advance one simulated hour (manual control; one generative beat). */
export async function advanceHour(state: FamilyState): Promise<Utterance[]> {
  if (state.paused) return [];
  return runBeat(state, { simMinutes: 60, ageDays: 1 / 24 });
}

/**
 * Advance one simulated day = one day of Mike's life (real-time aging).
 * The living loop passes a fractional ageDays (real elapsed time) and the
 * clock position to continue from; manual +1 day uses the defaults.
 */
export async function advanceDay(
  state: FamilyState,
  opts: { hourAfter?: number; minuteAfter?: number; ageDays?: number } = {},
): Promise<void> {
  ensureStateShape(state);
  const r = rng(state.day * 7919 + 13);
  const active = activeEventsOf(state);
  const event = active[0]?.description;
  economyTick(state.economy, state.day, r);
  // An active weather arc owns the sky until it resolves.
  if (!active.some((e) => e.kind === 'weather')) state.weather = pick(r, WEATHERS);
  state.tension = clamp(state.tension + (r() * 24 - 14) + (event ? 8 : 0));
  state.warmth = clamp(state.warmth + (r() * 16 - 7) - (state.tension > 55 ? 5 : 0));

  const titles = ['The Day of Small Victories', 'Tea, Calls and Compromises', 'The Blue Cup Summit',
    'Rain on the Garden', 'Box City Shrinks', 'A Story Before Sleep', 'Market Day Diplomacy'];
  const title = event ? `The Day of: ${event}` : pick(r, titles);
  const utterances = state.today.length ? state.today.slice(-160) : await dialogue(state, r);
  state.days.push({
    day: state.day, title, warmth: Math.round(state.warmth), tension: Math.round(state.tension),
    summary: `${active.length ? `Living through: ${active.map((e) => e.description).join('; ')}. ` : ''}Weather ${state.weather}. Balance ${formatINR(state.economy.balance)}, house fund ${houseGoalProgress(state.economy)}%. Warmth ${Math.round(state.warmth)}, tension ${Math.round(state.tension)}.`,
    utterances,
  });
  reflect(state, r);
  ageEveryone(state, opts.ageDays ?? 1);
  for (const g of state.goals) g.progress = clamp(g.progress + r() * 0.4, 0, 100);
  state.goals.find((g) => g.id === 'g3')!.progress = houseGoalProgress(state.economy);
  state.today = [];
  state.day += 1;
  state.hour = opts.hourAfter ?? 7;
  state.minute = opts.minuteAfter ?? 0;
  pruneState(state);
}
