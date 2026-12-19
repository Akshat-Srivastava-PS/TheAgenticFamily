import { economyTick, formatINR, houseGoalProgress } from './economy.js';
import { getProvider } from './llm.js';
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
  const rooms = ROOM_BY_HOUR[state.hour] ?? ROOM_BY_HOUR[19];
  for (const agent of Object.values(state.agents)) {
    agent.room = rooms[agent.id];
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
    { original: 'Chai ready hai, uth jao!', translation: 'Tea is ready, wake up!', language: 'Hindi mix' },
    { original: 'Five more minutes, Viv. The bed has custody.', translation: 'Five more minutes, Viv. The bed has custody.', language: 'English' },
    { original: 'Mama, loket kahan?', translation: 'Mama, where is the rocket?', language: 'Hindi mix' },
  ],
  friction: [
    { original: 'You were on calls all evening. The boxes, the biscuits — all me.', translation: 'You were on calls all evening. The boxes, the biscuits — all me.', language: 'English' },
    { original: 'I know. Sorry. Tonight I clear, you rest — pakka.', translation: 'I know. Sorry. Tonight I clear, you rest — promise.', language: 'English-Hindi' },
    { original: 'Blue cup! Mera blue cup!', translation: 'Blue cup! My blue cup!', language: 'Hindi mix' },
    { original: 'Budget dekha? Is month thoda sambhal ke.', translation: 'Seen the budget? Let us be careful this month.', language: 'Hindi mix' },
  ],
  affection: [
    { original: 'Golu-molu, idhar aao, story sunte hain.', translation: 'Golu-molu, come here, let us hear a story.', language: 'Hindi mix' },
    { original: 'Your painting corner looks like a tiny sunrise.', translation: 'Your painting corner looks like a tiny sunrise.', language: 'English' },
    { original: 'Papa loket phir up!', translation: 'Papa, rocket up again!', language: 'Mike-ish' },
  ],
  evening: [
    { original: 'Khichdi on the floor cushions, like day one.', translation: 'Khichdi on the floor cushions, like day one.', language: 'English' },
    { original: 'House fund is at ${pct}%. Garden, we are coming.', translation: 'House fund progress noted. Garden, we are coming.', language: 'English' },
    { original: 'Kal school mein painting day hai.', translation: 'Tomorrow is painting day at school.', language: 'Hindi' },
  ],
};

/** Act: produce a short exchange. LLM when configured, templates otherwise. */
export async function dialogue(state: FamilyState, r: () => number): Promise<Utterance[]> {
  const provider = getProvider();
  if (provider.name !== 'mock') {
    const context = Object.values(state.agents)
      .map((a) => `${a.name} (${a.role}, mood ${a.mood}, thought: ${a.thought})`).join('\n');
    const reply = await provider.complete(
      'You simulate a family of AI agents. Reply ONLY with a JSON array of 3-5 objects: {speaker:"viv"|"bob"|"mike",original,translation,language,thought}. They may speak Hindi, English, a mix, or invented words; translation is always English. Include real friction and affection.',
      `Day ${state.day}, hour ${state.hour}, weather ${state.weather}, warmth ${state.warmth}, tension ${state.tension}.\n${context}\nQueued event: ${state.queuedEvents[0] ?? 'none'}. Whisper: ${state.whisper ?? 'none'}.`,
    );
    if (reply) {
      try {
        const parsed = JSON.parse(reply.replace(/```json|```/g, '')) as Partial<Utterance>[];
        if (Array.isArray(parsed) && parsed.length) {
          return parsed.slice(0, 6).map((u) => ({
            speaker: (u.speaker ?? 'viv') as Utterance['speaker'],
            original: String(u.original ?? ''), translation: String(u.translation ?? ''),
            language: String(u.language ?? 'mixed'), thought: u.thought,
            room: state.agents[(u.speaker as AgentId) ?? 'viv']?.room ?? 'living', hour: state.hour,
          }));
        }
      } catch { /* fall through to templates */ }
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
      translation: line.translation, language: line.language,
      thought: state.agents[speaker].thought, room: state.agents[speaker].room, hour: state.hour,
    };
  });
}

/** Reflect + learn: nightly lessons, skill XP, trait drift, relationship updates. */
export function reflect(state: FamilyState, r: () => number): void {
  const argued = state.tension > 45;
  const lessons: [AgentId, string][] = argued
    ? [['bob', 'When Viv goes quiet, help first, joke later.'], ['viv', 'Say the need plainly before it becomes a storm.']]
    : [['viv', 'Small rituals — chai, story, cushions — hold the house together.'], ['bob', 'Play first, then the to-do list feels smaller.']];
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

/** Advance one simulated hour. */
export async function advanceHour(state: FamilyState): Promise<Utterance[]> {
  if (state.paused) return [];
  const r = rng(state.day * 1000 + state.hour * 37 + 11);
  agentTick(state, r);
  const lines = state.hour >= 6 && state.hour < 22 ? await dialogue(state, r) : [];
  state.today.push(...lines);
  state.hour = (state.hour + 1) % 24;
  if (state.hour === 0) await advanceDay(state);
  return lines;
}

/** Advance one simulated day = one day of Mike's life (real-time aging). */
export async function advanceDay(state: FamilyState): Promise<void> {
  const r = rng(state.day * 7919 + 13);
  const event = state.queuedEvents.shift();
  economyTick(state.economy, state.day, r);
  state.weather = pick(r, WEATHERS);
  state.tension = clamp(state.tension + (r() * 24 - 14) + (event ? 8 : 0));
  state.warmth = clamp(state.warmth + (r() * 16 - 7) - (state.tension > 55 ? 5 : 0));

  const titles = ['The Day of Small Victories', 'Chai, Calls and Compromises', 'The Blue Cup Summit',
    'Rain on the Garden', 'Dabba-Nagar Shrinks', 'A Story Before Sleep', 'Market Day Diplomacy'];
  const title = event ? `The Day of: ${event}` : pick(r, titles);
  const utterances = state.today.length ? state.today : await dialogue(state, r);
  state.days.push({
    day: state.day, title, warmth: Math.round(state.warmth), tension: Math.round(state.tension),
    summary: `${event ? `God-mode event: ${event}. ` : ''}Weather ${state.weather}. Balance ${formatINR(state.economy.balance)}, house fund ${houseGoalProgress(state.economy)}%. Warmth ${Math.round(state.warmth)}, tension ${Math.round(state.tension)}.`,
    utterances,
  });
  reflect(state, r);
  // Mike ages in real time: one simulated day = one day of life.
  state.agents.mike.ageYears = Math.round((state.agents.mike.ageYears + 1 / 365) * 10000) / 10000;
  state.agents.viv.ageYears = Math.round((state.agents.viv.ageYears + 1 / 365) * 10000) / 10000;
  state.agents.bob.ageYears = Math.round((state.agents.bob.ageYears + 1 / 365) * 10000) / 10000;
  for (const g of state.goals) g.progress = clamp(g.progress + r() * 0.4, 0, 100);
  state.goals.find((g) => g.id === 'g3')!.progress = houseGoalProgress(state.economy);
  state.today = [];
  state.day += 1;
  state.hour = 7;
}
