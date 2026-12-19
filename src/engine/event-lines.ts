import type { AgentId, EventKind, FamilyState, Room, WorldEvent } from './types.js';
import { assessLine, type RecentLine } from './variety.js';

/**
 * Event-aware mock turns: when the LLM quota is out, god mode must not
 * die. These combinatorial lines keep every turn anchored to the active
 * event arc — its phase, its practical adaptations (meals, bedding,
 * rooms, money), and the family's friction/affection about it — without
 * repeating: template × rotating detail gives dozens of unique lines
 * per kind before any reuse. All lines are pure English; the
 * translation field mirrors the original.
 */

type LinePair = [string, string]; // original, translation (identical: English)
type SpeakerLines = Record<AgentId, LinePair[]>;

const DETAILS: Record<EventKind, string[]> = {
  visitor: ['the tea tray', 'the extra bedding', 'the morning breakfast', 'the bathroom queue', "Mike's story", 'the old photo album', 'the hot food', 'the sofa corner'],
  weather: ['the raindrops on the window', 'the wet clothes', 'the smell of fritters', 'the umbrella corner', 'the flash of lightning', 'the hot tea', 'the closed windows', 'the drumming rain sound'],
  power: ['the candlelight', 'the still fan', 'the fridge door', 'the phone battery', 'the story in the dark', 'the inverter hum', 'the warm room', 'the torch game'],
  festival: ['the box of sweets', 'the colourful decorations', 'the lamp light', 'the new clothes', 'the photo moment', 'the drumbeat', 'the henna colour', 'the prayer tray'],
  pet: ['the small bowl', 'the bell collar', 'the spot under the sofa', 'the play ball', 'the morning walk', 'the soft bed', 'the wagging tail', 'the sound of eating'],
  object: ['the new corner', 'the box packing', 'the first use', 'the cleaning cloth', "Mike's hands", 'the photo angle', 'the cup of hot tea', "everyone's opinion"],
  illness: ['the hot soup', 'the thermometer', 'the medicine time', 'the soft blanket', 'the quiet room', 'the water bottle', "the doctor's advice", 'the restful day'],
  money: ['the budget diary', 'the house fund', 'the coins in the piggy bank', "the month's accounts", 'the grocery list', 'the electricity bill', 'the savings plan', 'the accounts over tea'],
  job: ['the offer news', 'the office timing', "the team's congratulations", 'the new responsibility', 'the salary maths', 'the home plan', 'the celebration tea', "tomorrow's preparation"],
  generic: ['the new plan', 'the changed routine', "everyone's opinion", 'the mood at home', 'thinking about tomorrow', 'the chat over tea', "Mike's questions", 'the small win'],
};

const LINES: Record<EventKind, SpeakerLines> = {
  visitor: {
    viv: [
      ['{detail} is ready for {name}; the house feels welcoming now.', '{detail} is ready for {name}; the house feels welcoming now.'],
      ['With {name} here, the food will be special too — let me sort out {detail} first.', 'With {name} here, the food will be special too — let me sort out {detail} first.'],
      ['Sleeping arrangements will have to bend for {name}; put {detail} over there.', 'Sleeping arrangements will have to bend for {name}; put {detail} over there.'],
      ["I have told {name} about Mike's routine; now it is time for {detail}.", "I have told {name} about Mike's routine; now it is time for {detail}."],
    ],
    bob: [
      ['{name} gets the good seat, I get {detail} duty. Fair trade.', '{name} gets the good seat, I get {detail} duty. Fair trade.'],
      ['With {name} in the house, my desk corner is officially {detail} headquarters.', 'With {name} in the house, my desk corner is officially {detail} headquarters.'],
      ['{name}, you just rest — {detail} and tea are my responsibility.', '{name}, you just rest — {detail} and tea are my responsibility.'],
      ['Guest mode: {detail} sorted, stories loading, Mike already performing for {name}.', 'Guest mode: {detail} sorted, stories loading, Mike already performing for {name}.'],
    ],
    mike: [
      ['{name}! Look at my rocket, and {detail} too!', '{name}! Look at my rocket, and {detail} too!'],
      ['I want to sit near {name}; we will play the game with {detail}!', 'I want to sit near {name}; we will play the game with {detail}!'],
      ['Mama, show {name} {detail}!', 'Mama, show {name} {detail}!'],
      ['{name} is my friend, and {detail} is mine!', '{name} is my friend, and {detail} is mine!'],
    ],
  },
  weather: {
    viv: [
      ['The rain has changed the plan — handle {detail}, and outside work can wait until tomorrow.', 'The rain has changed the plan — handle {detail}, and outside work can wait until tomorrow.'],
      ['Windows shut, {detail} inside; home is our whole world today.', 'Windows shut, {detail} inside; home is our whole world today.'],
      ['In this rain, {detail} and hot food — that is the cure.', 'In this rain, {detail} and hot food — that is the cure.'],
      ['Keep Mike away from the rain, and keep an eye on {detail}.', 'Keep Mike away from the rain, and keep an eye on {detail}.'],
    ],
    bob: [
      ['Rain check on everything: {detail} is the new itinerary.', 'Rain check on everything: {detail} is the new itinerary.'],
      ['Market run cancelled by the rain; {detail} and indoor heroics instead.', 'Market run cancelled by the rain; {detail} and indoor heroics instead.'],
      ['Listen to that rain — {detail} makes it a concert.', 'Listen to that rain — {detail} makes it a concert.'],
      ['The garden is a swimming pool now. {detail} duty is mine.', 'The garden is a swimming pool now. {detail} duty is mine.'],
    ],
    mike: [
      ['Drumming rain! Look at {detail}!', 'Drumming rain! Look at {detail}!'],
      ['Mama, I want to get wet in the rain, hold {detail}!', 'Mama, I want to get wet in the rain, hold {detail}!'],
      ['Lightning flashed! Come near {detail}!', 'Lightning flashed! Come near {detail}!'],
      ['A rain song, with {detail} for the rhythm!', 'A rain song, with {detail} for the rhythm!'],
    ],
  },
  power: {
    viv: [
      ['With the power gone, {detail} is our support; everyone stay in one room.', 'With the power gone, {detail} is our support; everyone stay in one room.'],
      ['Do not keep opening the fridge; keep {detail} safe.', 'Do not keep opening the fridge; keep {detail} safe.'],
      ['Eat early in the dark, and keep {detail} close.', 'Eat early in the dark, and keep {detail} close.'],
      ['Mike is scared of the dark; make a game out of {detail}.', 'Mike is scared of the dark; make a game out of {detail}.'],
    ],
    bob: [
      ['Power cut diaries: {detail}, no fan, full family council.', 'Power cut diaries: {detail}, no fan, full family council.'],
      ['Inverter maths says {detail} survives the night. Probably.', 'Inverter maths says {detail} survives the night. Probably.'],
      ['Called the electricity office again; meanwhile {detail} is our sun.', 'Called the electricity office again; meanwhile {detail} is our sun.'],
      ['No screens, no fan — {detail} and stories it is.', 'No screens, no fan — {detail} and stories it is.'],
    ],
    mike: [
      ['Dark! Mama, light {detail}!', 'Dark! Mama, light {detail}!'],
      ['Where did the light go? Look at {detail}, it is shining!', 'Where did the light go? Look at {detail}, it is shining!'],
      ['Papa, the game with {detail} in the dark!', 'Papa, the game with {detail} in the dark!'],
      ['I will not blow out the candle; {detail} is my friend.', 'I will not blow out the candle; {detail} is my friend.'],
    ],
  },
  festival: {
    viv: [
      ['It is a festival, so {detail} first and the other work later.', 'It is a festival, so {detail} first and the other work later.'],
      ['Decorations done, now {detail} — the house is glowing.', 'Decorations done, now {detail} — the house is glowing.'],
      ['{detail} is kept for everyone; Mike gets a small share first.', '{detail} is kept for everyone; Mike gets a small share first.'],
      ['This festival, {detail} will become our new tradition.', 'This festival, {detail} will become our new tradition.'],
    ],
    bob: [
      ['Festival mode: {detail} sorted, camera ready, sweets guarded.', 'Festival mode: {detail} sorted, camera ready, sweets guarded.'],
      ['The budget saluted the festival; {detail} won hearts.', 'The budget saluted the festival; {detail} won hearts.'],
      ['A photo with {detail} is a must; Mike, smile.', 'A photo with {detail} is a must; Mike, smile.'],
      ['Lights, {detail}, and my legendary dance — in that order.', 'Lights, {detail}, and my legendary dance — in that order.'],
    ],
    mike: [
      ['Festival! {detail} is mine!', 'Festival! {detail} is mine!'],
      ['Mama, {detail} is shining, I want to dance!', 'Mama, {detail} is shining, I want to dance!'],
      ['Sweets and {detail}, I want both!', 'Sweets and {detail}, I want both!'],
      ['Papa, put {detail} up high, like the rocket!', 'Papa, put {detail} up high, like the rocket!'],
    ],
  },
  pet: {
    viv: [
      ["{prop}'s food on time, {detail} in its place — the rules are forming.", "{prop}'s food on time, {detail} in its place — the rules are forming."],
      ['{prop} has claimed the house; it sleeps near {detail}.', '{prop} has claimed the house; it sleeps near {detail}.'],
      ["Between Mike and {prop}'s friendship, {detail} keeps getting in the way.", "Between Mike and {prop}'s friendship, {detail} keeps getting in the way."],
      ['New cleaning routine: after {prop}, {detail}.', 'New cleaning routine: after {prop}, {detail}.'],
    ],
    bob: [
      ['{prop} update: {detail} conquered, sofa negotiations ongoing.', '{prop} update: {detail} conquered, sofa negotiations ongoing.'],
      ['We adopted a {prop}; the {prop} adopted {detail}.', 'We adopted a {prop}; the {prop} adopted {detail}.'],
      ['Pet duty roster: I walk, Viv feeds, Mike supervises {detail}.', 'Pet duty roster: I walk, Viv feeds, Mike supervises {detail}.'],
      ['{prop} looked at {detail} like it pays rent here.', '{prop} looked at {detail} like it pays rent here.'],
    ],
    mike: [
      ['My {prop}! {detail} is mine too!', 'My {prop}! {detail} is mine too!'],
      ['Show {prop} {detail}, it is laughing!', 'Show {prop} {detail}, it is laughing!'],
      ['Mama, feed {prop} in {detail}!', 'Mama, feed {prop} in {detail}!'],
      ['{prop} friend, rocket friend, {detail} friend!', '{prop} friend, rocket friend, {detail} friend!'],
    ],
  },
  object: {
    viv: [
      ['The new {prop} is here; {detail} will have to adjust around it.', 'The new {prop} is here; {detail} will have to adjust around it.'],
      ["The {prop}'s corner is decided; {detail} will not go there now.", "The {prop}'s corner is decided; {detail} will not go there now."],
      ['Seeing the {prop}, home feels new; {detail} is shining too.', 'Seeing the {prop}, home feels new; {detail} is shining too.'],
      ['Cleaning rule for the {prop}: once a week, along with {detail}.', 'Cleaning rule for the {prop}: once a week, along with {detail}.'],
    ],
    bob: [
      ['{prop} assembled, {detail} survived, manual ignored successfully.', '{prop} assembled, {detail} survived, manual ignored successfully.'],
      ['New {prop}, new opinions — {detail} has the strongest one.', 'New {prop}, new opinions — {detail} has the strongest one.'],
      ["The {prop}'s first test with {detail} passed.", "The {prop}'s first test with {detail} passed."],
      ['We bought a {prop}; Mike bought the rights to {detail}.', 'We bought a {prop}; Mike bought the rights to {detail}.'],
    ],
    mike: [
      ['New {prop}! Keep {detail} near!', 'New {prop}! Keep {detail} near!'],
      ['Mama, I want to touch the {prop}, and {detail} too!', 'Mama, I want to touch the {prop}, and {detail} too!'],
      ['{prop} is mine, {detail} is also mine!', '{prop} is mine, {detail} is also mine!'],
      ['Papa, {prop} up? {detail} down?', 'Papa, {prop} up? {detail} down?'],
    ],
  },
  illness: {
    viv: [
      ['{sick} needs rest; {detail} will arrive on time.', '{sick} needs rest; {detail} will arrive on time.'],
      ['With a fever, {detail} is the cure; everything else can wait.', 'With a fever, {detail} is the cure; everything else can wait.'],
      ["Do not disturb {sick}'s sleep; put {detail} down gently.", "Do not disturb {sick}'s sleep; put {detail} down gently."],
      ['The doctor said {detail} and rest — that is what we will do.', 'The doctor said {detail} and rest — that is what we will do.'],
    ],
    bob: [
      ['Care roster active: {detail} duty mine, worry duty shared for {sick}.', 'Care roster active: {detail} duty mine, worry duty shared for {sick}.'],
      ['{detail} ready for {sick}, house quiet, phone silent.', '{detail} ready for {sick}, house quiet, phone silent.'],
      ['I will handle the chores; {sick} handles recovering, {detail} assists.', 'I will handle the chores; {sick} handles recovering, {detail} assists.'],
      ['Thermometer says better; {detail} says keep going gently.', 'Thermometer says better; {detail} says keep going gently.'],
    ],
    mike: [
      ['{detail} is hot, blow on it!', '{detail} is hot, blow on it!'],
      ['Mama, give me {detail}, then I want to play.', 'Mama, give me {detail}, then I want to play.'],
      ['Sick day, {detail} friend.', 'Sick day, {detail} friend.'],
      ['Papa, keep {detail} near, sleep is coming.', 'Papa, keep {detail} near, sleep is coming.'],
    ],
  },
  money: {
    viv: [
      ['After the money news, {detail} will have to be reviewed again.', 'After the money news, {detail} will have to be reviewed again.'],
      ['The budget has changed; {detail} will follow it.', 'The budget has changed; {detail} will follow it.'],
      ['Keep {detail} carefully; this is an accounting month.', 'Keep {detail} carefully; this is an accounting month.'],
      ['For the house fund, {detail} gets wisdom, not cuts.', 'For the house fund, {detail} gets wisdom, not cuts.'],
    ],
    bob: [
      ['Money news absorbed: {detail} updated, panic declined.', 'Money news absorbed: {detail} updated, panic declined.'],
      ['{detail} says we adapt; the garden house still believes in us.', '{detail} says we adapt; the garden house still believes in us.'],
      ['New rule after this news: {detail} first, treats later.', 'New rule after this news: {detail} first, treats later.'],
      ['Balance changed, plan changed, {detail} witnessed everything.', 'Balance changed, plan changed, {detail} witnessed everything.'],
    ],
    mike: [
      ['Coin in the piggy bank, coin in {detail}!', 'Coin in the piggy bank, coin in {detail}!'],
      ['Mama, does money mean {detail}?', 'Mama, does money mean {detail}?'],
      ['Papa, is {detail} the big one?', 'Papa, is {detail} the big one?'],
      ['Saving, saving, {detail} saving!', 'Saving, saving, {detail} saving!'],
    ],
  },
  job: {
    viv: [
      ['After the work news, {detail} is our new map.', 'After the work news, {detail} is our new map.'],
      ['Once {detail} is settled, the home routine will settle too.', 'Once {detail} is settled, the home routine will settle too.'],
      ['This news deserves tea with {detail}.', 'This news deserves tea with {detail}.'],
      ['Tell Mike too; {detail} is big for him as well.', 'Tell Mike too; {detail} is big for him as well.'],
    ],
    bob: [
      ['Work news, home edition: {detail} is step one.', 'Work news, home edition: {detail} is step one.'],
      ['{detail} sorted, then we celebrate like responsible adults. Mostly.', '{detail} sorted, then we celebrate like responsible adults. Mostly.'],
      ['New chapter, same team — {detail} gets a front-row seat.', 'New chapter, same team — {detail} gets a front-row seat.'],
      ["The office will change; home's {detail} will not.", "The office will change; home's {detail} will not."],
    ],
    mike: [
      ["Papa's work, {detail} game!", "Papa's work, {detail} game!"],
      ['Mama, is {detail} the big one?', 'Mama, is {detail} the big one?'],
      ['Happy day, {detail} day!', 'Happy day, {detail} day!'],
      ['Look at {detail}, everyone is laughing!', 'Look at {detail}, everyone is laughing!'],
    ],
  },
  generic: {
    viv: [
      ['"{desc}" — {detail} will have to adjust around it.', '"{desc}" — {detail} will have to adjust around it.'],
      ['After what happened, {detail} comes first.', 'After what happened, {detail} comes first.'],
      ['The house is making sense of this new thing through {detail}.', 'The house is making sense of this new thing through {detail}.'],
      ['The plan has changed, but {detail} is our support.', 'The plan has changed, but {detail} is our support.'],
    ],
    bob: [
      ['New situation, new plan: {detail} first, jokes second.', 'New situation, new plan: {detail} first, jokes second.'],
      ['"{desc}" — okay, Team Srivastava adapts, {detail} included.', '"{desc}" — okay, Team Srivastava adapts, {detail} included.'],
      ['{detail} sorted; the rest of this event can queue up.', '{detail} sorted; the rest of this event can queue up.'],
      ['We bend, we do not break — {detail} is proof.', 'We bend, we do not break — {detail} is proof.'],
    ],
    mike: [
      ['What happened? Look at {detail}!', 'What happened? Look at {detail}!'],
      ['Mama, will we play the game with {detail} now?', 'Mama, will we play the game with {detail} now?'],
      ['Big day, {detail} day!', 'Big day, {detail} day!'],
      ['Papa, come near {detail}, everyone is here.', 'Papa, come near {detail}, everyone is here.'],
    ],
  },
};

const PHASE_FLAVOUR: Record<string, LinePair[]> = {
  arrival: [
    ['This happened suddenly — ', 'This happened suddenly — '],
    ['Listen, listen, ', 'Listen, listen, '],
  ],
  resolving: [
    ['Now everything is settling. ', 'Now everything is settling. '],
    ['Slowly it is becoming normal. ', 'Slowly it is becoming normal. '],
  ],
};

export interface EventMockTurn {
  line: { speaker: AgentId; original: string; translation: string; language: string };
  moves: Partial<Record<AgentId, Room>>;
  thoughts: Partial<Record<AgentId, string>>;
  plans: Partial<Record<AgentId, string>>;
  moods: Partial<Record<AgentId, string>>;
  topic: string;
  tone: 'warm' | 'playful' | 'friction' | 'makeup' | 'calm' | 'busy';
}

const ROOM_ROTATIONS: Record<EventKind, Record<AgentId, Room>[]> = {
  visitor: [
    { viv: 'kitchen', bob: 'living', mike: 'living' },
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'bedroom', bob: 'living', mike: 'kids' },
    { viv: 'kitchen', bob: 'kitchen', mike: 'living' },
  ],
  weather: [
    { viv: 'kitchen', bob: 'living', mike: 'living' },
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'kids', bob: 'living', mike: 'kids' },
  ],
  power: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'kitchen', bob: 'living', mike: 'living' },
    { viv: 'bedroom', bob: 'bedroom', mike: 'kids' },
  ],
  festival: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'kitchen', bob: 'garden', mike: 'garden' },
    { viv: 'garden', bob: 'garden', mike: 'garden' },
  ],
  pet: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'garden', bob: 'garden', mike: 'garden' },
    { viv: 'kitchen', bob: 'living', mike: 'living' },
  ],
  object: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'bedroom', bob: 'living', mike: 'kids' },
    { viv: 'kitchen', bob: 'living', mike: 'living' },
  ],
  illness: [
    { viv: 'kitchen', bob: 'living', mike: 'kids' },
    { viv: 'kids', bob: 'kitchen', mike: 'kids' },
    { viv: 'living', bob: 'bedroom', mike: 'kids' },
  ],
  money: [
    { viv: 'living', bob: 'living', mike: 'kids' },
    { viv: 'kitchen', bob: 'kitchen', mike: 'living' },
  ],
  job: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'kitchen', bob: 'bedroom', mike: 'kids' },
  ],
  generic: [
    { viv: 'living', bob: 'living', mike: 'living' },
    { viv: 'kitchen', bob: 'living', mike: 'kids' },
  ],
};

/**
 * Combinatorial angle lines: long arcs (a week-long visit = hundreds of
 * turns) exhaust 4 templates × 8 details and start circling. These
 * per-speaker angles (meals, rest, stories, walks, photos, routine,
 * budget, gratitude…) multiply the pool so semantic selection always
 * has a genuinely fresh candidate.
 */
const ANGLES: Record<AgentId, string[]> = {
  viv: [
    'With {anchor} in our day, let us plan tomorrow around {detail} so nobody is rushed.',
    'I keep noticing how {detail} changes the mood while {anchor} lasts.',
    'A small routine helps during {anchor}: {detail} first, then everything else.',
    'Whoever handles {detail} today gets the evening off — {anchor} is work enough.',
    'I want one quiet minute with {detail} before {anchor} runs away with the day.',
    'Let us write down what worked about {detail} during {anchor}, for next time.',
    'Mike learns so much watching {detail} while {anchor} unfolds.',
    'If {detail} goes well today, {anchor} will feel easier.',
  ],
  bob: [
    'New plan for {anchor}: I take {detail}, you two take the sofa.',
    'Honestly, {detail} is running this house during {anchor}.',
    'Let me photograph {detail} before {anchor} changes it again.',
    'Small win report on {anchor}: {detail} is finally under control.',
    'What if {detail} becomes our ritual whenever {anchor} happens?',
    'I owe someone a thank-you for {detail} in the middle of {anchor}. Probably you, Viv.',
    'Mike, when you are older, {anchor} stories about {detail} are coming.',
    'Budget, mood, energy — {anchor} touches all three through {detail}.',
  ],
  mike: [
    'Mama, {detail} is my favourite while {anchor} is here!',
    'Papa, can {detail} come to the park after {anchor}?',
    'I counted {detail} during {anchor}. One, two, many!',
    'Shh, {detail} is sleeping through {anchor}. Wake up soon!',
    'My rocket flies over {detail} and {anchor}. Zoom!',
    'I will draw {anchor} and {detail} with the red crayon.',
    'Who is hiding near {detail}? {anchor} cannot hide from me!',
    'Yay for {anchor}! Clap clap for {detail}!',
  ],
};

export function eventMockTurn(
  state: FamilyState, ev: WorldEvent, speaker: AgentId, recentOriginals: (string | RecentLine)[],
): EventMockTurn {
  const details = DETAILS[ev.kind];
  const templates = LINES[ev.kind][speaker];
  const sickName = ev.subject ? state.agents[ev.subject].name : 'Mike';
  const fill = (text: string, detail: string) => text
    .replaceAll('{name}', ev.visitorName ?? 'Guest')
    .replaceAll('{prop}', ev.propLabel ?? 'pet')
    .replaceAll('{sick}', sickName)
    .replaceAll('{desc}', ev.description)
    .replaceAll('{anchor}', ev.visitorName ?? ev.propLabel
      ?? (ev.kind === 'weather' ? 'the rain'
        : ev.kind === 'power' ? 'the power cut'
        : ev.kind === 'illness' ? 'this sick day'
        : ev.kind === 'festival' ? 'the festival'
        : ev.description))
    .replaceAll('{detail}', detail);

  // Candidate pool: kind templates × details PLUS combinatorial
  // angles × details. Pick the candidate least similar to recent
  // lines (semantic selection), rotating the starting point so the
  // same winner is not picked every cycle. Event keywords are exempt
  // from saturation — anchoring requires them.
  const recentLines: RecentLine[] = recentOriginals.map((r) =>
    typeof r === 'string' ? { speaker: '', original: r } : r);
  const candidates: LinePair[] = [];
  for (const template of templates) {
    for (const detail of details) {
      candidates.push([fill(template[0], detail), fill(template[1], detail)]);
    }
  }
  for (const angle of ANGLES[speaker]) {
    for (const detail of details) {
      const line = fill(angle, detail);
      candidates.push([line, line]);
    }
  }
  let chosen: LinePair | null = null;
  let bestSimilarity = Infinity;
  const startAt = (ev.turnsElapsed * 7) % candidates.length;
  for (let i = 0; i < candidates.length; i++) {
    const pair = candidates[(startAt + i) % candidates.length];
    const verdict = assessLine(pair[0], speaker, recentLines, {
      checkSaturation: false,
    });
    if (!verdict.nearDuplicate) { chosen = pair; break; }
    if (verdict.similarity < bestSimilarity) {
      bestSimilarity = verdict.similarity;
      chosen = pair;
    }
  }
  chosen ??= candidates[0];

  const flavour = PHASE_FLAVOUR[ev.phase];
  if (flavour && ev.turnsElapsed % 3 === 0) {
    const f = flavour[Math.floor(ev.turnsElapsed / 3) % flavour.length];
    chosen = [f[0] + chosen[0], f[1] + chosen[1]];
  }

  const rotations = ROOM_ROTATIONS[ev.kind];
  const moves = { ...rotations[Math.floor(ev.turnsElapsed / 2) % rotations.length] };
  if (ev.kind === 'illness' && ev.subject) {
    moves[ev.subject] = ev.subject === 'mike' ? 'kids' : 'bedroom';
  }

  const detail = details[ev.turnsElapsed % details.length];
  const anchor = ev.kind === 'visitor' ? `${ev.visitorName ?? 'Guest'} is here`
    : ev.kind === 'weather' ? 'the rain outside'
    : ev.kind === 'power' ? 'the power cut'
    : ev.description;
  const thoughts: Partial<Record<AgentId, string>> = {
    viv: `Because of ${anchor}: ${detail} needs my attention.`,
    bob: `Adapting around ${anchor} — ${detail} is my department.`,
    mike: `${anchor}! ${detail} is mine!`,
  };
  const plans: Partial<Record<AgentId, string>> = {
    viv: `Keep the house running around ${anchor}.`,
    bob: `Handle ${detail}; keep everyone calm about ${anchor}.`,
    mike: `Stay close, watch ${detail}.`,
  };
  const moods: Partial<Record<AgentId, string>> = {
    viv: ev.phase === 'arrival' ? 'alert, organising' : 'adapting',
    bob: ev.phase === 'arrival' ? 'surprised, helpful' : 'steady, adjusting',
    mike: ev.kind === 'illness' && ev.subject === 'mike' ? 'unwell, clingy' : 'excited, watchful',
  };
  return {
    line: {
      speaker,
      original: chosen[0].slice(0, 240),
      translation: chosen[1].slice(0, 240),
      language: 'English',
    },
    moves, thoughts, plans, moods,
    topic: `${ev.kind}: ${ev.description}`.slice(0, 80),
    tone: ev.kind === 'festival' || ev.kind === 'pet' ? 'playful'
      : ev.kind === 'illness' || ev.kind === 'power' ? 'busy' : 'warm',
  };
}
