import type {
  AgentId, EventKind, EventPhase, FamilyState, Room, WorldEvent,
} from './types.js';

/**
 * God-mode event arcs. An event dropped into the world is not consumed by
 * one line: it becomes an ACTIVE WORLD EVENT with a phase
 * (arrival → adapting → resolving → resolved), derived effects on the
 * scene/economy/needs, and a dominant place in every turn's context until
 * it resolves. Multiple events stack. This module is pure (no Node APIs)
 * so the client can import deriveSceneEffects directly.
 */

const clamp = (n: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
const AGENTS: AgentId[] = ['viv', 'bob', 'mike'];

const VISITOR_WORDS = /\b(dadi|nani|dada|nana|mummy|papa|mother|father|mom|dad|aunty|aunt|uncle|chacha|chachi|mama|mami|bua|cousin|brother|sister|bhai|behen|friend|guest|visitor|relative|in-laws?|grandma|grandmother|grandpa|grandfather|neighbour|neighbor)\b/i;
const VISIT_VERBS = /\b(arrives?|arriving|comes?|coming|visits?|visiting|stays?|staying|moves? in|drops? by|shows? up|at the door|knock)/i;

export function classifyEvent(description: string): EventKind {
  const d = description.toLowerCase();
  if (/\b(power (cut|outage|failure)|bijli|blackout|no electricity|lights? (out|gone|off)|inverter)\b/.test(d)) return 'power';
  if (/\b(rain|baarish|storm|thunder|lightning|flood|heat ?wave|cold ?wave|snow|hail|monsoon|wind)\b/.test(d)) return 'weather';
  if (VISITOR_WORDS.test(d) && VISIT_VERBS.test(d)) return 'visitor';
  if (/\b(birthday|festival|diwali|holi|eid|christmas|anniversary|celebration|party|puja|rakhi|navratri|ganpati|new year)\b/.test(d)) return 'festival';
  if (/\b(puppy|dog|kitten|cat|pet|parrot|fish|rabbit|hamster|turtle)\b/.test(d)) return 'pet';
  if (/\b(fever|ill|sick|unwell|cold|cough|flu|vomit|injury|hurt|fell|hospital|doctor|medicine|bukhar|bimaar)\b/.test(d)) return 'illness';
  if (/\b(promotion|promoted|job|fired|layoff|offer letter|increment|raise|bonus|interview|resign|transfer|work from home ends|office reopens)\b/.test(d)) return 'job';
  if (/\b(money|rupees?|₹|lakh|lottery|windfall|bill|debt|loan|expense|salary|refund|inheritance|lost (his|her|the) wallet|price)\b/.test(d)) return 'money';
  if (/\b(toy|gift|present|bicycle|cycle|scooter|car|fridge|washing machine|tv|television|laptop|phone|sofa|bed|plant|book|parcel|delivery|package|new .{0,20}(arrives|comes|delivered))\b/.test(d)) return 'object';
  if (VISITOR_WORDS.test(d)) return 'visitor';
  return 'generic';
}

/** Arc length in turns: watchable, scaled by kind and any stated span. */
export function eventDurationTurns(kind: EventKind, description: string): number {
  const d = description.toLowerCase();
  const days = /(\d+)\s*(day|din)/.exec(d);
  const weeks = /(\d+|a|one)\s*(week|hafta)/.exec(d);
  const months = /(\d+|a|one)\s*(month|mahina)/.exec(d);
  let stated = 0;
  if (months) stated = (months[1] === 'a' || months[1] === 'one' ? 1 : Number(months[1])) * 900;
  else if (weeks) stated = (weeks[1] === 'a' || weeks[1] === 'one' ? 1 : Number(weeks[1])) * 300;
  else if (days) stated = Number(days[1]) * 60;
  const base: Record<EventKind, number> = {
    visitor: 180, weather: 60, power: 45, festival: 90, pet: 360,
    object: 60, illness: 90, money: 60, job: 90, generic: 45,
  };
  return Math.max(24, Math.min(1200, stated || base[kind]));
}

function visitorNameOf(description: string): string {
  const m = VISITOR_WORDS.exec(description);
  if (!m) return 'Guest';
  const w = m[1].toLowerCase();
  const names: Record<string, string> = {
    dadi: 'Dadi', nani: 'Nani', dada: 'Dada', nana: 'Nana',
    mummy: 'Mummy', mother: 'Mummy', mom: 'Mummy',
    papa: 'Papa', father: 'Papa', dad: 'Papa',
    aunty: 'Aunty', aunt: 'Aunty', uncle: 'Uncle',
    chacha: 'Chacha', chachi: 'Chachi', mama: 'Mama ji', mami: 'Mami', bua: 'Bua',
    grandma: 'Dadi', grandmother: 'Dadi', grandpa: 'Dada', grandfather: 'Dada',
  };
  return names[w] ?? (w[0].toUpperCase() + w.slice(1));
}

function subjectOf(description: string): AgentId | undefined {
  const d = description.toLowerCase();
  if (/\b(mike|golu|baby|toddler|beta)\b/.test(d)) return 'mike';
  if (/\b(viv|mama|mother|wife|teacher)\b/.test(d)) return 'viv';
  if (/\b(bob|papa|father|husband)\b/.test(d)) return 'bob';
  return undefined;
}

function propLabelOf(kind: EventKind, description: string): string | undefined {
  const d = description.toLowerCase();
  if (kind === 'pet') {
    const m = /\b(puppy|dog|kitten|cat|parrot|fish|rabbit|hamster|turtle)\b/.exec(d);
    return m ? m[1] : 'pet';
  }
  if (kind === 'object') {
    const m = /\b(toy \w+|bicycle|cycle|scooter|car|fridge|washing machine|tv|laptop|phone|sofa|bed|plant|book|parcel|gift|present)\b/.exec(d);
    return m ? m[1] : 'new thing';
  }
  return undefined;
}

const KIND_EFFECTS: Record<EventKind, string[]> = {
  visitor: ['extra person in the house', 'meals & sleeping arrangements adapt', 'routines bend around the guest'],
  weather: ['weather changes outside', 'plans move indoors', 'windows, clothes, chai — all react'],
  power: ['lights out, candlelight', 'fans/screens off', 'everyone gathers in one room'],
  festival: ['decorations up', 'sweets & special food', 'celebration budget from the ledger'],
  pet: ['new family member with paws', 'feeding & play duties', 'Mike has a new best friend'],
  object: ['new prop in the house', 'everyone has opinions about it', 'it finds its corner'],
  illness: ['rest in bed', 'soup, medicine, thermometer', 'others take over the chores'],
  money: ['ledger changes', 'budget conversation', 'house-fund maths redone'],
  job: ['mood & plans shift', 'money and time recalculated', 'celebration or worry at home'],
  generic: ['the household adapts around it', 'plans and talk bend toward it'],
};

/** Create (but do not yet apply) an event arc from a god-mode description. */
export function createWorldEvent(state: FamilyState, description: string): WorldEvent {
  const kind = classifyEvent(description);
  const beat = state.beatCount ?? 0;
  const ev: WorldEvent = {
    id: `ev-b${beat}-${(state.activeEvents?.length ?? 0) + (state.eventHistory?.length ?? 0) + 1}`,
    description: description.trim().slice(0, 200),
    kind,
    phase: 'arrival',
    startedBeat: beat,
    startedDay: state.day,
    durationTurns: eventDurationTurns(kind, description),
    turnsElapsed: 0,
    announced: false,
    effects: [...KIND_EFFECTS[kind]],
  };
  if (kind === 'visitor') ev.visitorName = visitorNameOf(description);
  if (kind === 'illness' || kind === 'job') ev.subject = subjectOf(description) ?? (kind === 'illness' ? 'mike' : 'bob');
  if (kind === 'pet' || kind === 'object') {
    ev.propLabel = propLabelOf(kind, description);
    ev.persistent = true;
  }
  return ev;
}

function ledger(state: FamilyState, label: string, amount: number, category: string): void {
  state.economy.balance += amount;
  state.economy.ledger.push({
    id: `led-ev-${state.beatCount ?? 0}-${state.economy.ledger.length}`,
    day: state.day, label, amount, category,
  });
  if (state.economy.ledger.length > 300) state.economy.ledger = state.economy.ledger.slice(-300);
}

function rememberAll(state: FamilyState, ev: WorldEvent, text: string, valence: number): void {
  for (const id of AGENTS) {
    state.memories.push({
      id: `mem-${id}-${ev.id}`, agent: id, day: state.day, text: text.slice(0, 240),
      importance: 0.9, valence, createdAt: state.day * 24 + state.hour,
    });
  }
}

/**
 * Activate an event NOW: it appears in state immediately (banner on the
 * next client poll), surroundings/economy/needs change at once, and the
 * family reacts from the very next turn. Returns the arc.
 */
export function activateEvent(state: FamilyState, description: string): WorldEvent {
  state.activeEvents ??= [];
  const ev = createWorldEvent(state, description);
  state.activeEvents.push(ev);
  const { viv, bob, mike } = state.agents;

  switch (ev.kind) {
    case 'visitor': {
      const name = ev.visitorName ?? 'Guest';
      const existing = state.world.find((p) => p.name === name);
      if (existing) {
        existing.place = 'the house';
        existing.note = ev.description;
      } else {
        state.world.push({ name, relation: 'visiting family', place: 'the house', relationship: 70, note: ev.description });
      }
      ledger(state, `${name} visiting — extra groceries & chai`, -2500, 'event');
      viv.plan = `Settle ${name} in: bedding, chai, dinner plan.`;
      bob.plan = `Give up my desk corner gracefully; ${name} gets the good seat.`;
      mike.plan = `${name}! Khelna hai!`;
      viv.thought = `${name} is here. House must feel like home for them too.`;
      bob.thought = `${name} in the house — routines bend, hearts expand.`;
      mike.thought = `${name} aa gaye! Naya dost!`;
      viv.mood = 'welcoming, organising'; bob.mood = 'warm, adjusting'; mike.mood = 'thrilled';
      state.warmth = clamp(state.warmth + 4); state.tension = clamp(state.tension + 3);
      break;
    }
    case 'weather': {
      state.weather = /storm|thunder|lightning/.test(ev.description.toLowerCase()) ? 'thunderstorm' : 'heavy rain';
      viv.plan = 'Clothes in, windows shut, pakode plan.';
      bob.plan = 'No garden, no market run — indoor day.';
      mike.plan = 'Baarish dekho khidki se!';
      viv.thought = 'Rain changes every plan I made today.';
      bob.thought = 'Rain on the roof, chai in hand — could be worse.';
      mike.thought = 'Tana-tan! Baarish ki awaaz!';
      state.warmth = clamp(state.warmth + 2);
      break;
    }
    case 'power': {
      viv.plan = 'Candles out, fridge stays shut, early dinner.';
      bob.plan = 'Check the fuse box, call the electricity office.';
      mike.plan = 'Andhera! Mama paas raho.';
      viv.thought = 'No light, no fan — keep Mike calm, keep it cosy.';
      bob.thought = 'Inverter math: what do we actually need tonight?';
      mike.thought = 'Andhera bada hai. Mama ki godi chhoti nahi.';
      state.tension = clamp(state.tension + 5); state.warmth = clamp(state.warmth + 2);
      break;
    }
    case 'festival': {
      ledger(state, `Festival: ${ev.description.slice(0, 60)}`, -4000, 'event');
      viv.plan = 'Decorations, sweets list, who to call first.';
      bob.plan = 'Lights duty and mithai duty. Both mine.';
      mike.plan = 'Rang! Mithaas! Nachna hai!';
      viv.thought = 'A festival makes even this small house glow.';
      bob.thought = 'Budget took a hit; hearts did not.';
      mike.thought = 'Ghar saj gaya! Tyohar hai!';
      state.warmth = clamp(state.warmth + 6); state.tension = clamp(state.tension - 3);
      for (const id of AGENTS) state.agents[id].needs.fun = clamp(state.agents[id].needs.fun + 10);
      break;
    }
    case 'pet': {
      ledger(state, `New ${ev.propLabel ?? 'pet'} — food, bowl, first vet visit`, -3000, 'event');
      viv.plan = `Feeding chart for the ${ev.propLabel}; no shoes chewed.`;
      bob.plan = 'Pet-proof the cables before the pet proofs them for us.';
      mike.plan = 'Mera dost! Mera wala dost!';
      viv.thought = 'One more heartbeat in this house.';
      bob.thought = 'We are officially outnumbered by cute.';
      mike.thought = 'Chhota dost, bada dil!';
      state.warmth = clamp(state.warmth + 6);
      for (const id of AGENTS) state.agents[id].needs.affection = clamp(state.agents[id].needs.affection + 8);
      break;
    }
    case 'object': {
      ledger(state, `New ${ev.propLabel ?? 'thing'} for the house`, -3500, 'event');
      viv.plan = `Find the right corner for the ${ev.propLabel}.`;
      bob.plan = 'Unbox, assemble, pretend the manual helped.';
      mike.plan = 'Mera! Pehle main chhoounga!';
      viv.thought = 'New things change how a room breathes.';
      bob.thought = 'Assembly is my love language.';
      mike.thought = 'Naya naya! Cham cham!';
      state.warmth = clamp(state.warmth + 3);
      break;
    }
    case 'illness': {
      const sick = state.agents[ev.subject ?? 'mike'];
      sick.room = ev.subject === 'mike' ? 'kids' : 'bedroom';
      sick.mood = 'unwell, resting';
      sick.needs.energy = clamp(sick.needs.energy - 30);
      sick.thought = 'Body says stop. Everyone else says soup.';
      sick.plan = 'Rest. Fluids. No heroics.';
      for (const id of AGENTS) {
        if (id === ev.subject) continue;
        state.agents[id].plan = `Care for ${sick.name}: soup, medicine, quiet house.`;
        state.agents[id].thought = `${sick.name} unwell — everything else can wait.`;
        state.agents[id].mood = 'worried, caring';
      }
      ledger(state, `Medicine & doctor for ${sick.name}`, -1200, 'event');
      state.tension = clamp(state.tension + 6); state.warmth = clamp(state.warmth + 3);
      break;
    }
    case 'money': {
      const negative = /\b(bill|debt|loan|lost|expense|price|fine)\b/i.test(ev.description);
      ledger(state, ev.description.slice(0, 70), negative ? -8000 : 15000, 'event');
      viv.plan = 'Redo this month\'s budget around the news.';
      bob.plan = 'House-fund maths, again, with feeling.';
      mike.plan = 'Gullak mein sikka dalna hai.';
      viv.thought = 'Money news is never just money.';
      bob.thought = negative ? 'Tighten, but do not panic.' : 'A little breathing room. Guard it.';
      state.tension = clamp(state.tension + (negative ? 6 : -4));
      state.warmth = clamp(state.warmth + (negative ? -2 : 4));
      break;
    }
    case 'job': {
      const who = state.agents[ev.subject ?? 'bob'];
      const good = /\b(promotion|promoted|offer|increment|raise|bonus)\b/i.test(ev.description);
      who.mood = good ? 'proud, buzzing' : 'shaken, thinking';
      who.thought = good ? 'It happened. Wait till they hear.' : 'One door closes; I need a plan before panic.';
      who.plan = good ? 'Celebrate small, plan big.' : 'Update CV, call people, keep routine for Mike.';
      for (const id of AGENTS) {
        if (id === ev.subject) continue;
        state.agents[id].thought = `${who.name}'s work news changes our map a little.`;
      }
      if (good) ledger(state, 'Job news — small celebration', -2000, 'event');
      state.warmth = clamp(state.warmth + (good ? 6 : 2));
      state.tension = clamp(state.tension + (good ? -3 : 7));
      break;
    }
    default: {
      viv.plan = `Adapt the day around: ${ev.description}`;
      bob.plan = 'New situation, new plan. Team Srivastava.';
      mike.thought = 'Kuch bada hua hai. Sab dekh rahe hain.';
      viv.thought = `This changes the day: ${ev.description}`;
      bob.thought = 'Okay. Recalibrate everything, gently.';
      state.tension = clamp(state.tension + 3);
    }
  }
  rememberAll(state, ev, `Day ${state.day}: god-mode event — ${ev.description}. The house adapted around it.`,
    ev.kind === 'illness' || ev.kind === 'power' ? -0.3 : 0.6);
  return ev;
}

export function phaseFor(ev: WorldEvent): EventPhase {
  if (ev.turnsElapsed >= ev.durationTurns) return 'resolved';
  const frac = ev.turnsElapsed / ev.durationTurns;
  if (ev.turnsElapsed < 3) return 'arrival';
  if (frac < 0.7) return 'adapting';
  return 'resolving';
}

/** Resolve an arc now (god-mode button or natural end). Returns it or null. */
export function resolveEvent(state: FamilyState, id: string): WorldEvent | null {
  state.activeEvents ??= [];
  state.eventHistory ??= [];
  const idx = state.activeEvents.findIndex((e) => e.id === id);
  if (idx < 0) return null;
  const [ev] = state.activeEvents.splice(idx, 1);
  ev.phase = 'resolved';
  ev.resolvedBeat = state.beatCount ?? 0;
  ev.announced = false; // resolution world line still owed
  state.eventHistory.push(ev);
  if (state.eventHistory.length > 20) state.eventHistory = state.eventHistory.slice(-20);
  // Surroundings settle back.
  if (ev.kind === 'weather' && !state.activeEvents.some((e) => e.kind === 'weather')) {
    state.weather = 'clearing skies';
  }
  if (ev.kind === 'illness' && ev.subject) {
    const a = state.agents[ev.subject];
    a.mood = 'recovering, brighter';
    a.needs.energy = clamp(a.needs.energy + 25);
    a.plan = 'Back to normal, slowly.';
  }
  if (ev.kind === 'visitor' && ev.visitorName) {
    const p = state.world.find((w) => w.name === ev.visitorName);
    if (p) { p.place = 'another city'; p.note = `Visited on day ${ev.startedDay}; the house still talks about it.`; }
    state.warmth = clamp(state.warmth + 2);
  }
  rememberAll(state, ev, `Day ${state.day}: it settled — ${ev.description} became part of our story.`, 0.5);
  return ev;
}

/**
 * Advance every active arc by one turn. Returns arcs that resolved this
 * turn (their resolution world lines are owed to the feed).
 */
export function tickEvents(state: FamilyState): WorldEvent[] {
  state.activeEvents ??= [];
  const resolved: WorldEvent[] = [];
  for (const ev of [...state.activeEvents]) {
    ev.turnsElapsed += 1;
    ev.phase = phaseFor(ev);
    if (ev.phase === 'resolved') {
      const done = resolveEvent(state, ev.id);
      if (done) resolved.push(done);
    }
  }
  return resolved;
}

export function activeEventsOf(state: FamilyState): WorldEvent[] {
  return state.activeEvents ?? [];
}

/** Set/replace the whisper nudge (default target: Viv). */
export function setWhisper(state: FamilyState, text: string | null, agent: AgentId = 'viv'): void {
  if (!text?.trim()) {
    state.whisper = null;
    state.whisperState = null;
    return;
  }
  state.whisperState = { text: text.trim().slice(0, 200), agent, turnsLeft: 6 };
  state.whisper = state.whisperState.text;
}

/** Words a turn should touch to count as anchored to this event. */
export function anchorTokens(ev: WorldEvent): string[] {
  const kindWords: Record<EventKind, string[]> = {
    visitor: ['dadi', 'nani', 'guest', 'visitor', 'mehmaan', 'aunty', 'uncle', 'bedding', 'bistar'],
    weather: ['rain', 'baarish', 'storm', 'thunder', 'window', 'khidki', 'wet', 'bheeg', 'pakode', 'umbrella', 'chhata'],
    power: ['power', 'bijli', 'candle', 'mombatti', 'andhera', 'dark', 'light', 'fan', 'inverter'],
    festival: ['festival', 'tyohar', 'mithai', 'sweet', 'decoration', 'saj', 'celebrat', 'diya', 'rang'],
    pet: ['pet', 'puppy', 'dog', 'kitten', 'cat', 'paw', 'tail', 'bowl', 'kutta', 'billi'],
    object: ['new', 'naya', 'unbox', 'corner', 'dabba'],
    illness: ['fever', 'bukhar', 'sick', 'bimaar', 'soup', 'medicine', 'dawai', 'rest', 'thermometer', 'doctor'],
    money: ['money', 'paisa', 'budget', 'balance', 'bill', 'house fund', 'gullak', 'rupee'],
    job: ['job', 'work', 'office', 'promotion', 'salary', 'boss', 'team', 'offer'],
    generic: [],
  };
  const stop = new Set(['the', 'and', 'for', 'with', 'arrives', 'arrive', 'comes', 'come', 'this', 'that', 'into', 'from', 'will', 'have', 'been', 'their', 'there', 'about', 'after', 'before', 'house', 'family']);
  const fromDesc = ev.description.toLowerCase().split(/[^a-z\u0900-\u097f]+/)
    .filter((w) => w.length > 3 && !stop.has(w));
  const extra = [ev.visitorName?.toLowerCase(), ev.propLabel?.toLowerCase()].filter(Boolean) as string[];
  return [...new Set([...kindWords[ev.kind], ...fromDesc, ...extra])];
}

/** Is this text visibly about the event? (LLM anchoring check.) */
export function isAnchored(text: string, ev: WorldEvent): boolean {
  const t = text.toLowerCase();
  return anchorTokens(ev).some((tok) => t.includes(tok));
}

/** Dominant-context block for the LLM prompt. Empty when no arcs active. */
export function eventPromptBlock(state: FamilyState): string {
  const events = activeEventsOf(state);
  const whisper = state.whisperState;
  if (!events.length && !whisper) return '';
  const lines: string[] = [];
  if (events.length) {
    lines.push(
      'ACTIVE WORLD EVENTS — the dominant reality of the house right now. ' +
      'Every line, thought, plan and room choice must visibly adapt to these until they resolve; ' +
      'do not drift to unrelated topics. React, plan around it, disagree/agree about it, ' +
      'adjust meals, rooms, sleeping arrangements, money and routines because of it:',
    );
    for (const ev of events) {
      const phaseGuide = ev.phase === 'arrival'
        ? 'it just happened — shock, welcome, first reactions'
        : ev.phase === 'adapting'
          ? 'the family is living with it and adapting routines around it'
          : 'it is winding down — gratitude, relief, settling back';
      lines.push(
        `- [${ev.kind}, phase: ${ev.phase}, turn ${ev.turnsElapsed}/${ev.durationTurns}] ${ev.description} ` +
        `(${phaseGuide}; effects: ${ev.effects.join('; ')})`,
      );
    }
  }
  if (whisper && whisper.turnsLeft > 0) {
    const name = state.agents[whisper.agent].name;
    lines.push(
      `WHISPER: a thought keeps returning to ${name}: "${whisper.text}". ` +
      `${name} is strongly nudged by it — their next lines/thoughts/plans bend toward it, ` +
      'and the others notice something is on their mind.',
    );
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Scene effects: what the dollhouse must show because of active events
// ---------------------------------------------------------------------------

export interface SceneEffects {
  raining: boolean;
  storm: boolean;
  powerCut: boolean;
  visitors: { name: string; room: Room }[];
  decorations: boolean;
  props: { label: string; kind: 'pet' | 'object'; room: Room }[];
  sickAgent: AgentId | null;
  banners: { id: string; text: string; phase: EventPhase; kind: EventKind }[];
}

export function deriveSceneEffects(state: FamilyState): SceneEffects {
  const events = activeEventsOf(state);
  const fx: SceneEffects = {
    raining: /rain|storm/.test(state.weather),
    storm: state.weather === 'thunderstorm',
    powerCut: false,
    visitors: [],
    decorations: false,
    props: [],
    sickAgent: null,
    banners: events.map((ev) => ({
      id: ev.id,
      text: `⚡ ${ev.description}`,
      phase: ev.phase,
      kind: ev.kind,
    })),
  };
  for (const ev of events) {
    switch (ev.kind) {
      case 'weather': fx.raining = true; fx.storm = fx.storm || /storm|thunder/.test(ev.description.toLowerCase()); break;
      case 'power': fx.powerCut = true; break;
      case 'visitor': fx.visitors.push({ name: ev.visitorName ?? 'Guest', room: 'living' }); break;
      case 'festival': fx.decorations = true; break;
      case 'pet': fx.props.push({ label: ev.propLabel ?? 'pet', kind: 'pet', room: 'living' }); break;
      case 'object': fx.props.push({ label: ev.propLabel ?? 'new thing', kind: 'object', room: 'living' }); break;
      case 'illness': fx.sickAgent = ev.subject ?? 'mike'; break;
      default: break;
    }
  }
  // Settled pets/objects stay in the home after their arc resolves.
  for (const ev of state.eventHistory ?? []) {
    if (ev.persistent && (ev.kind === 'pet' || ev.kind === 'object')) {
      const label = ev.propLabel ?? ev.kind;
      if (!fx.props.some((p) => p.label === label)) {
        fx.props.push({ label, kind: ev.kind, room: 'living' });
      }
    }
  }
  return fx;
}

/**
 * Room constraints an event imposes, whatever the generator suggested:
 * rain/power keeps everyone in, the sick agent rests, a visitor pulls
 * the family toward shared rooms.
 */
export function constrainMoves(
  state: FamilyState,
  moves: Partial<Record<AgentId, Room>>,
): Partial<Record<AgentId, Room>> {
  const out = { ...moves };
  for (const ev of activeEventsOf(state)) {
    if (ev.kind === 'weather' || ev.kind === 'power') {
      for (const id of AGENTS) {
        if (out[id] === 'garden' || out[id] === 'outside') out[id] = 'living';
      }
    }
    if (ev.kind === 'illness' && ev.subject) {
      out[ev.subject] = ev.subject === 'mike' ? 'kids' : 'bedroom';
    }
  }
  return out;
}
