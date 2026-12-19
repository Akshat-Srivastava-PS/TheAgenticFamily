import { describe, expect, it } from 'vitest';
import {
  activateEvent, classifyEvent, deriveSceneEffects, eventDurationTurns,
  eventPromptBlock, isAnchored, resolveEvent, setWhisper,
} from '../src/engine/events.js';
import type { LlmProvider } from '../src/engine/llm.js';
import { seedState } from '../src/engine/seed.js';
import { runBeat } from '../src/engine/simulation.js';

const mock: LlmProvider = { name: 'mock', complete: async () => null };

describe('god-mode event arcs', () => {
  it('classifies kinds and scales duration by stated span', () => {
    expect(classifyEvent('Dadi arrives for a week')).toBe('visitor');
    expect(classifyEvent('heavy rain, power cut')).toBe('power');
    expect(classifyEvent('heavy rain all evening')).toBe('weather');
    expect(classifyEvent("Mike's birthday party")).toBe('festival');
    expect(classifyEvent('a puppy joins the family')).toBe('pet');
    expect(classifyEvent('Viv has a fever')).toBe('illness');
    expect(classifyEvent('Bob gets a promotion')).toBe('job');
    expect(eventDurationTurns('visitor', 'Dadi arrives for a week')).toBe(300);
    expect(eventDurationTurns('weather', 'rain')).toBe(60);
    expect(eventDurationTurns('generic', 'a surprise')).toBeGreaterThanOrEqual(24);
  });

  it('activation reshapes surroundings, economy, plans and memories at once', () => {
    const s = seedState();
    const balanceBefore = s.economy.balance;
    const ev = activateEvent(s, 'Dadi arrives for a week');
    expect(ev.phase).toBe('arrival');
    expect(s.activeEvents).toHaveLength(1);
    expect(s.economy.balance).toBeLessThan(balanceBefore); // extra groceries
    expect(s.agents.viv.plan).toContain('Dadi');
    expect(s.world.some((p) => p.name === 'Dadi' && p.place === 'the house')).toBe(true);
    for (const id of ['viv', 'bob', 'mike'] as const) {
      expect(s.memories.some((m) => m.agent === id && m.text.includes('Dadi arrives'))).toBe(true);
    }
    const fx = deriveSceneEffects(s);
    expect(fx.visitors).toEqual([{ name: 'Dadi', room: 'living' }]);
    expect(fx.banners[0].text).toContain('Dadi arrives');
  });

  it('keeps 8+ mock turns anchored to a visitor arc, unique lines, rooms adapt', async () => {
    const s = seedState();
    activateEvent(s, 'Dadi arrives for a week');
    const lines: string[] = [];
    const rooms = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const out = await runBeat(s, { provider: mock });
      const spoken = out.filter((u) => u.speaker !== 'world');
      expect(spoken).toHaveLength(1);
      lines.push(spoken[0].original);
      rooms.add(`${s.agents.viv.room}/${s.agents.bob.room}/${s.agents.mike.room}`);
      // Every turn visibly about Dadi / guest adaptation.
      const ev = s.activeEvents![0];
      expect(isAnchored(`${spoken[0].original} ${spoken[0].translation}`, ev)).toBe(true);
      expect(s.lastTopic).toContain('visitor');
    }
    expect(new Set(lines).size).toBe(lines.length);
    expect(rooms.size).toBeGreaterThan(1);
    expect(s.activeEvents![0].turnsElapsed).toBe(10);
    expect(s.activeEvents![0].phase).toBe('adapting');
  });

  it('rain + power cut stack: scene dims, nobody goes to the garden, talk stays on it', async () => {
    const s = seedState();
    activateEvent(s, 'heavy rain all evening');
    activateEvent(s, 'power cut in the whole building');
    expect(s.activeEvents).toHaveLength(2);
    expect(s.weather).toContain('rain');
    const fx = deriveSceneEffects(s);
    expect(fx.raining).toBe(true);
    expect(fx.powerCut).toBe(true);
    expect(fx.banners).toHaveLength(2);
    const lines: string[] = [];
    for (let i = 0; i < 8; i++) {
      const out = await runBeat(s, { provider: mock });
      const spoken = out.filter((u) => u.speaker !== 'world')[0];
      lines.push(spoken.original);
      for (const a of Object.values(s.agents)) {
        expect(['garden', 'outside']).not.toContain(a.room);
      }
      expect(s.activeEvents!.some((e) => isAnchored(`${spoken.original} ${spoken.translation}`, e))).toBe(true);
    }
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('prompt block makes active events the dominant context', () => {
    const s = seedState();
    activateEvent(s, 'Dadi arrives for a week');
    setWhisper(s, 'paint the sunny corner this weekend', 'viv');
    const block = eventPromptBlock(s);
    expect(block).toContain('ACTIVE WORLD EVENTS');
    expect(block).toContain('dominant reality');
    expect(block).toContain('Dadi arrives for a week');
    expect(block).toContain('phase: arrival');
    expect(block).toContain('WHISPER');
    expect(block).toContain('paint the sunny corner');
  });

  it('LLM turns that ignore the event are replaced by anchored turns', async () => {
    const s = seedState();
    activateEvent(s, 'Dadi arrives for a week');
    const drifting: LlmProvider = {
      name: 'fake-llm',
      complete: async (system, user) => {
        // The event must be in the prompt the model receives.
        expect(user).toContain('ACTIVE WORLD EVENTS');
        expect(system).toContain('ONE line');
        return JSON.stringify({
          topic: 'stock market', tone: 'calm', speaker: 'viv',
          original: 'The index fund did something interesting today.',
          translation: 'The index fund did something interesting today.',
          language: 'English', moves: { viv: 'garden' },
          thoughts: { viv: 'Charts.', bob: 'Charts?', mike: 'Chart chart.' },
          warmthDelta: 0, tensionDelta: 0,
        });
      },
    };
    const out = await runBeat(s, { provider: drifting });
    expect(s.lastBeatSource).toBe('mock-fallback');
    expect(s.lastLlmError).toContain('ignored the active god-mode event');
    const spoken = out.filter((u) => u.speaker !== 'world')[0];
    expect(isAnchored(`${spoken.original} ${spoken.translation}`, s.activeEvents![0])).toBe(true);
  });

  it('anchored LLM turns pass through untouched', async () => {
    const s = seedState();
    activateEvent(s, 'Dadi arrives for a week');
    const anchored: LlmProvider = {
      name: 'fake-llm',
      complete: async () => JSON.stringify({
        topic: 'welcoming Dadi', tone: 'warm', speaker: 'viv',
        original: 'Dadi, chai pehle ya Mike ki kahani pehle?',
        translation: 'Dadi, chai first or Mike\'s story first?',
        language: 'Hindi mix', moves: { viv: 'kitchen', bob: 'living', mike: 'living' },
        thoughts: { viv: 'Dadi looks tired.', bob: 'Guest mode.', mike: 'Dadi!' },
        warmthDelta: 2, tensionDelta: -1,
      }),
    };
    const out = await runBeat(s, { provider: anchored });
    expect(s.lastBeatSource).toBe('fake-llm');
    expect(out.filter((u) => u.speaker !== 'world')[0].original).toContain('Dadi, chai');
  });

  it('arc lifecycle: phases advance, natural resolution, manual resolve', async () => {
    const s = seedState();
    const ev = activateEvent(s, 'a small surprise parcel');
    ev.durationTurns = 6;
    for (let i = 0; i < 6; i++) await runBeat(s, { provider: mock });
    expect(s.activeEvents).toHaveLength(0);
    expect(s.eventHistory).toHaveLength(1);
    expect(s.eventHistory![0].phase).toBe('resolved');
    // Resolution announced in the feed.
    expect(s.today.some((u) => u.speaker === 'world' && u.original.includes('Settled'))).toBe(true);

    const s2 = seedState();
    const rain = activateEvent(s2, 'heavy rain');
    expect(s2.weather).toContain('rain');
    const done = resolveEvent(s2, rain.id);
    expect(done?.phase).toBe('resolved');
    expect(s2.weather).toBe('clearing skies');
    expect(resolveEvent(s2, 'nope')).toBeNull();
  });

  it('illness rests the sick agent and others adapt; festival decorates; pet persists', async () => {
    const s = seedState();
    activateEvent(s, 'Mike has a fever');
    expect(s.agents.mike.room).toBe('kids');
    expect(deriveSceneEffects(s).sickAgent).toBe('mike');
    for (let i = 0; i < 6; i++) {
      await runBeat(s, { provider: mock });
      expect(s.agents.mike.room).toBe('kids');
    }
    const s2 = seedState();
    activateEvent(s2, 'Diwali festival at home');
    expect(deriveSceneEffects(s2).decorations).toBe(true);
    const pet = activateEvent(s2, 'a puppy joins the family');
    resolveEvent(s2, pet.id);
    // Settled pet stays in the scene after its arc resolves.
    expect(deriveSceneEffects(s2).props.some((p) => p.kind === 'pet')).toBe(true);
  });

  it('whisper nudges the chosen agent over multiple turns, then fades', async () => {
    const s = seedState();
    setWhisper(s, 'the garden house is closer than you think', 'bob');
    expect(s.whisperState?.agent).toBe('bob');
    let bobSpokeWhisper = false;
    for (let i = 0; i < 6; i++) {
      const out = await runBeat(s, { provider: mock });
      const spoken = out.filter((u) => u.speaker !== 'world')[0];
      if (spoken.speaker === 'bob' && spoken.original.includes('garden house')) {
        bobSpokeWhisper = true;
      }
      if (i < 5) expect(s.whisperState).not.toBeNull();
    }
    expect(bobSpokeWhisper).toBe(true);
    expect(s.whisperState).toBeNull();
    expect(s.whisper).toBeNull();
  });

  it('active arcs survive a persistence round-trip (state normalization)', async () => {
    const s = seedState();
    activateEvent(s, 'Dadi arrives for a week');
    await runBeat(s, { provider: mock });
    const revived = JSON.parse(JSON.stringify(s)) as typeof s;
    const out = await runBeat(revived, { provider: mock });
    expect(revived.activeEvents).toHaveLength(1);
    expect(revived.activeEvents![0].turnsElapsed).toBe(2);
    const spoken = out.filter((u) => u.speaker !== 'world')[0];
    expect(isAnchored(`${spoken.original} ${spoken.translation}`, revived.activeEvents![0])).toBe(true);
    // Old-shape state (no event fields) still loads.
    const old = seedState() as unknown as Record<string, unknown>;
    delete old.activeEvents; delete old.eventHistory; delete old.whisperState;
    const out2 = await runBeat(old as never, { provider: mock });
    expect(out2.length).toBeGreaterThan(0);
  });
});
