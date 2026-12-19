import type { AgentId, EventKind, FamilyState, Room, WorldEvent } from './types.js';

/**
 * Event-aware mock turns: when the LLM quota is out, god mode must not
 * die. These combinatorial lines keep every turn anchored to the active
 * event arc — its phase, its practical adaptations (meals, bedding,
 * rooms, money), and the family's friction/affection about it — without
 * repeating: template × rotating detail gives dozens of unique lines
 * per kind before any reuse.
 */

type LinePair = [string, string]; // original, translation
type SpeakerLines = Record<AgentId, LinePair[]>;

const DETAILS: Record<EventKind, string[]> = {
  visitor: ['chai ki tray', 'extra bistar', 'subah ka nashta', 'bathroom ki line', 'Mike ki kahani', 'purani photo album', 'garam khana', 'sofa wala kona'],
  weather: ['khidki par boondein', 'geele kapde', 'pakode ki khushboo', 'chhata wala kona', 'bijli ki chamak', 'garam chai', 'band khidkiyan', 'tana-tan awaaz'],
  power: ['mombatti ki roshni', 'band pankha', 'fridge ka darwaza', 'phone ki battery', 'andhere mein kahani', 'inverter ki awaaz', 'garam kamra', 'torch wala khel'],
  festival: ['mithai ka dabba', 'rang-birangi sajawat', 'diye ki roshni', 'naye kapde', 'photo wala pal', 'dhol ki thaap', 'mehndi ka rang', 'aarti ki thali'],
  pet: ['chhota bowl', 'ghanti wala collar', 'sofa ke neeche', 'khelne wali ball', 'subah ki sair', 'naram bistar', 'poochh ki hilna', 'khana khane ki awaaz'],
  object: ['naya kona', 'dabbe ki packing', 'pehla istemal', 'safai ka kapda', 'Mike ke haath', 'photo wala angle', 'garam chai ke saath', 'sabki raay'],
  illness: ['garam soup', 'thermometer', 'dawai ka time', 'naram kambal', 'shaant kamra', 'paani ki bottle', 'doctor ki salaah', 'aaram wala din'],
  money: ['budget wali diary', 'house fund', 'gullak ke sikke', 'mahine ka hisaab', 'sabzi ki list', 'bijli ka bill', 'bachat wala plan', 'chai par hisaab'],
  job: ['offer wali khabar', 'office ki timing', 'team ki badhai', 'nayi zimmedari', 'salary ka hisaab', 'ghar ka plan', 'celebration wali chai', 'kal ki taiyaari'],
  generic: ['naya plan', 'badli hui dincharya', 'sabki raay', 'ghar ka mahaul', 'kal ka sochna', 'chai par baat', 'Mike ke sawaal', 'chhoti si jeet'],
};

const LINES: Record<EventKind, SpeakerLines> = {
  visitor: {
    viv: [
      ['{name} ke liye {detail} ready hai, ab ghar mehman-nawaz lag raha hai.', '{detail} is ready for {name}; the house feels hospitable now.'],
      ['{name} aaye hain toh khana bhi khaas hoga — {detail} pehle sambhal loon.', 'With {name} here food will be special too — let me sort {detail} first.'],
      ['Sone ka intezaam {name} ke hisaab se badalna padega, {detail} wahan rakho.', 'Sleeping arrangements must bend for {name}; put {detail} there.'],
      ['{name} ko Mike ki dincharya bata di hai, ab {detail} ki baari.', 'I told {name} Mike\'s routine; now {detail}.'],
    ],
    bob: [
      ['{name} gets the good seat, I get {detail} duty. Fair trade.', '{name} gets the good seat, I get {detail} duty. Fair trade.'],
      ['With {name} in the house, my desk corner is officially {detail} headquarters.', 'With {name} in the house, my desk corner is officially {detail} headquarters.'],
      ['{name}, aap bas aaram karo — {detail} aur chai meri zimmedari.', '{name}, you just rest — {detail} and chai are my responsibility.'],
      ['Guest mode: {detail} sorted, stories loading, Mike already performing for {name}.', 'Guest mode: {detail} sorted, stories loading, Mike already performing for {name}.'],
    ],
    mike: [
      ['{name}! Mera loket dekho, {detail} bhi!', '{name}! Look at my rocket, and {detail} too!'],
      ['{name} paas baithna hai, {detail} wala khel khelenge!', 'I want to sit near {name}; we will play the {detail} game!'],
      ['Mama, {name} ko {detail} dikhao na!', 'Mama, show {name} the {detail}!'],
      ['{name} mera dost, {detail} mera wala!', '{name} is my friend, {detail} is mine!'],
    ],
  },
  weather: {
    viv: [
      ['Baarish ne plan badal diya — {detail} sambhalo, bahar ka kaam kal.', 'Rain changed the plan — handle {detail}, outside work tomorrow.'],
      ['Khidki band, {detail} andar, ab ghar hi duniya hai aaj.', 'Windows shut, {detail} inside; home is the world today.'],
      ['Is baarish mein {detail} aur garam khana — bas yahi ilaaj hai.', 'In this rain, {detail} and hot food — that is the cure.'],
      ['Mike ko baarish se door rakho, {detail} par nazar rakho.', 'Keep Mike away from the rain, watch {detail}.'],
    ],
    bob: [
      ['Rain check on everything: {detail} is the new itinerary.', 'Rain check on everything: {detail} is the new itinerary.'],
      ['Market run cancelled by baarish; {detail} and indoor heroics instead.', 'Market run cancelled by rain; {detail} and indoor heroics instead.'],
      ['Listen to that rain — {detail} makes it a concert.', 'Listen to that rain — {detail} makes it a concert.'],
      ['Garden is a swimming pool now. {detail} duty is mine.', 'Garden is a swimming pool now. {detail} duty is mine.'],
    ],
    mike: [
      ['Tana-tan baarish! {detail} dekho!', 'Tana-tan rain! Look at {detail}!'],
      ['Mama, baarish mein bheegna hai, {detail} pakdo!', 'Mama, I want to get wet in the rain, hold {detail}!'],
      ['Bijli chamki! {detail} paas aao!', 'Lightning flashed! Come near {detail}!'],
      ['Baarish wala gaana, {detail} wala taal!', 'Rain song, {detail} rhythm!'],
    ],
  },
  power: {
    viv: [
      ['Bijli gayi hai toh {detail} hi sahara hai, sab ek kamre mein raho.', 'With power gone, {detail} is our support; everyone stay in one room.'],
      ['Fridge mat kholo baar-baar, {detail} sambhal ke rakho.', 'Do not open the fridge again and again; keep {detail} safe.'],
      ['Andhere mein khana jaldi kha lo, {detail} paas rakho.', 'Eat early in the dark, keep {detail} close.'],
      ['Mike ko andhere se dar lag raha hai, {detail} se khel banao.', 'Mike is scared of the dark; make a game of {detail}.'],
    ],
    bob: [
      ['Power cut diaries: {detail}, no fan, full family council.', 'Power cut diaries: {detail}, no fan, full family council.'],
      ['Inverter maths says {detail} survives the night. Probably.', 'Inverter maths says {detail} survives the night. Probably.'],
      ['Called the electricity office again; meanwhile {detail} is our sun.', 'Called the electricity office again; meanwhile {detail} is our sun.'],
      ['No screens, no fan — {detail} and stories it is.', 'No screens, no fan — {detail} and stories it is.'],
    ],
    mike: [
      ['Andhera! Mama, {detail} jalao!', 'Dark! Mama, light {detail}!'],
      ['Bijli kahan gayi? {detail} dekho, chamak raha hai!', 'Where did the light go? Look at {detail}, it is shining!'],
      ['Papa, andhere mein {detail} wala khel!', 'Papa, the {detail} game in the dark!'],
      ['Mombatti phoonk nahi marunga, {detail} mera dost hai.', 'I will not blow the candle; {detail} is my friend.'],
    ],
  },
  festival: {
    viv: [
      ['Tyohar hai toh {detail} pehle, baaki kaam baad mein.', 'It is a festival, so {detail} first, other work later.'],
      ['Sajawat ho gayi, ab {detail} ki baari — ghar chamak raha hai.', 'Decorations done, now {detail} — the house is glowing.'],
      ['{detail} sabke liye rakha hai, Mike ko pehle chhota hissa.', '{detail} is kept for everyone; Mike gets a small share first.'],
      ['Is tyohar par {detail} hamari nayi parampara banegi.', 'This festival, {detail} will become our new tradition.'],
    ],
    bob: [
      ['Festival mode: {detail} sorted, camera ready, mithai guarded.', 'Festival mode: {detail} sorted, camera ready, sweets guarded.'],
      ['Budget ne tyohar ko salaam kiya, {detail} ne dil jeet liya.', 'The budget saluted the festival; {detail} won hearts.'],
      ['{detail} ke saath photo toh banti hai, Mike smile karo.', 'A photo with {detail} is a must; Mike, smile.'],
      ['Lights, {detail}, and my legendary dance — in that order.', 'Lights, {detail}, and my legendary dance — in that order.'],
    ],
    mike: [
      ['Tyohar! {detail} mera wala!', 'Festival! {detail} is mine!'],
      ['Mama, {detail} chamak raha hai, nachna hai!', 'Mama, {detail} is shining, I want to dance!'],
      ['Mithai aur {detail}, dono chahiye!', 'Sweets and {detail}, I want both!'],
      ['Papa, {detail} upar lagao, loket jaisa!', 'Papa, put {detail} up high, like the rocket!'],
    ],
  },
  pet: {
    viv: [
      ['{prop} ka khana time par, {detail} uski jagah par — niyam ban rahe hain.', '{prop}\'s food on time, {detail} in its place — rules are forming.'],
      ['{prop} ne ghar ko apna maan liya, {detail} ke paas sota hai.', '{prop} has claimed the house; sleeps near {detail}.'],
      ['Mike aur {prop} ki dosti mein {detail} beech mein aata hai.', 'Between Mike and {prop}\'s friendship, {detail} keeps coming.'],
      ['Safai ka naya routine: {prop} ke baad {detail}.', 'New cleaning routine: after {prop}, {detail}.'],
    ],
    bob: [
      ['{prop} update: {detail} conquered, sofa negotiations ongoing.', '{prop} update: {detail} conquered, sofa negotiations ongoing.'],
      ['We adopted a {prop}; the {prop} adopted {detail}.', 'We adopted a {prop}; the {prop} adopted {detail}.'],
      ['Pet duty roster: I walk, Viv feeds, Mike supervises {detail}.', 'Pet duty roster: I walk, Viv feeds, Mike supervises {detail}.'],
      ['{prop} looked at {detail} like it pays rent here.', '{prop} looked at {detail} like it pays rent here.'],
    ],
    mike: [
      ['Mera {prop}! {detail} bhi mera!', 'My {prop}! {detail} is mine too!'],
      ['{prop} ko {detail} dikhao, woh has raha hai!', 'Show {prop} the {detail}, it is laughing!'],
      ['Mama, {prop} ko khana do, {detail} mein do!', 'Mama, feed {prop}, in {detail}!'],
      ['{prop} dost, loket dost, {detail} dost!', '{prop} friend, rocket friend, {detail} friend!'],
    ],
  },
  object: {
    viv: [
      ['Naya {prop} aa gaya, {detail} uske hisaab se badalna padega.', 'The new {prop} is here; {detail} must adjust around it.'],
      ['{prop} ka kona tay ho gaya, ab {detail} wahan nahi jayega.', 'The {prop}\'s corner is decided; {detail} will not go there now.'],
      ['{prop} dekh ke ghar thoda naya lag raha hai, {detail} bhi chamak raha hai.', 'Seeing the {prop}, home feels new; {detail} is shining too.'],
      ['{prop} ki safai ka niyam: {detail} ke saath hafte mein ek baar.', 'Cleaning rule for the {prop}: once a week with {detail}.'],
    ],
    bob: [
      ['{prop} assembled, {detail} survived, manual ignored successfully.', '{prop} assembled, {detail} survived, manual ignored successfully.'],
      ['New {prop}, new opinions — {detail} has the strongest one.', 'New {prop}, new opinions — {detail} has the strongest one.'],
      ['{prop} ka pehla test {detail} ke saath pass ho gaya.', 'The {prop}\'s first test with {detail} passed.'],
      ['We bought a {prop}; Mike bought {detail} rights.', 'We bought a {prop}; Mike bought {detail} rights.'],
    ],
    mike: [
      ['Naya {prop}! {detail} paas rakho!', 'New {prop}! Keep {detail} near!'],
      ['Mama, {prop} chhoona hai, {detail} bhi!', 'Mama, I want to touch the {prop}, and {detail} too!'],
      ['{prop} mera wala, {detail} bhi mera wala!', '{prop} is mine, {detail} is also mine!'],
      ['Papa, {prop} upar? {detail} neeche?', 'Papa, {prop} up? {detail} down?'],
    ],
  },
  illness: {
    viv: [
      ['{sick} ko aaram chahiye, {detail} time par milega.', '{sick} needs rest; {detail} will arrive on time.'],
      ['Bukhar mein {detail} hi ilaaj hai, baaki sab ruk sakta hai.', 'In fever, {detail} is the cure; everything else can wait.'],
      ['{sick} ki neend kharab mat karo, {detail} dheere se rakho.', 'Do not disturb {sick}\'s sleep; place {detail} gently.'],
      ['Doctor ne kaha hai {detail} aur aaram — hum wahi karenge.', 'The doctor said {detail} and rest — that is what we will do.'],
    ],
    bob: [
      ['Care roster active: {detail} duty mine, worry duty shared for {sick}.', 'Care roster active: {detail} duty mine, worry duty shared for {sick}.'],
      ['{sick} ke liye {detail} ready, ghar shaant, phone silent.', '{detail} ready for {sick}, house quiet, phone silent.'],
      ['I will handle chores; {sick} handles recovering, {detail} assists.', 'I will handle chores; {sick} handles recovering, {detail} assists.'],
      ['Thermometer says better; {detail} says keep going gently.', 'Thermometer says better; {detail} says keep going gently.'],
    ],
    mike: [
      ['{detail} garam hai, phoonk maro!', '{detail} is hot, blow on it!'],
      ['Mama, {detail} do, phir khelna hai.', 'Mama, give {detail}, then I want to play.'],
      ['Bimaar wala din, {detail} wala dost.', 'Sick day, {detail} friend.'],
      ['Papa, {detail} paas rakho, neend aa rahi hai.', 'Papa, keep {detail} near, sleep is coming.'],
    ],
  },
  money: {
    viv: [
      ['Paisa ki khabar ke baad {detail} dobara dekhna padega.', 'After the money news, {detail} must be reviewed again.'],
      ['Budget badla hai, {detail} usi hisaab se chalega.', 'The budget changed; {detail} will follow it.'],
      ['{detail} sambhal ke rakho, ye mahina hisaab wala hai.', 'Keep {detail} carefully; this is an accounting month.'],
      ['House fund ke liye {detail} mein katauti nahi, samajhdari hogi.', 'For the house fund, {detail} gets wisdom, not cuts.'],
    ],
    bob: [
      ['Money news absorbed: {detail} updated, panic declined.', 'Money news absorbed: {detail} updated, panic declined.'],
      ['{detail} says we adapt; the garden house still believes in us.', '{detail} says we adapt; the garden house still believes in us.'],
      ['New rule after this khabar: {detail} pehle, shauk baad mein.', 'New rule after this news: {detail} first, treats later.'],
      ['Balance changed, plan changed, {detail} witnessed everything.', 'Balance changed, plan changed, {detail} witnessed everything.'],
    ],
    mike: [
      ['Gullak mein sikka, {detail} mein sikka!', 'Coin in the piggy bank, coin in {detail}!'],
      ['Mama, paisa matlab {detail}?', 'Mama, money means {detail}?'],
      ['Papa, {detail} bada wala hai?', 'Papa, is {detail} the big one?'],
      ['Bachat bachat, {detail} bachat!', 'Saving saving, {detail} saving!'],
    ],
  },
  job: {
    viv: [
      ['Kaam ki khabar ke baad {detail} hamara naya naksha hai.', 'After the work news, {detail} is our new map.'],
      ['{detail} tay ho jaye toh ghar ka routine bhi tay hoga.', 'Once {detail} is settled, the home routine will settle too.'],
      ['Is khabar par {detail} ke saath chai banti hai.', 'This news deserves chai with {detail}.'],
      ['Mike ko bhi batao, {detail} uske liye bhi bada hai.', 'Tell Mike too; {detail} is big for him as well.'],
    ],
    bob: [
      ['Work news, home edition: {detail} is step one.', 'Work news, home edition: {detail} is step one.'],
      ['{detail} sorted, then we celebrate like responsible adults. Mostly.', '{detail} sorted, then we celebrate like responsible adults. Mostly.'],
      ['New chapter, same team — {detail} gets a front-row seat.', 'New chapter, same team — {detail} gets a front-row seat.'],
      ['Office badlega, ghar ka {detail} nahi badlega.', 'Office will change; home\'s {detail} will not.'],
    ],
    mike: [
      ['Papa ka kaam, {detail} ka khel!', 'Papa\'s work, {detail} game!'],
      ['Mama, {detail} bada wala hai?', 'Mama, is {detail} the big one?'],
      ['Khushi wala din, {detail} wala din!', 'Happy day, {detail} day!'],
      ['{detail} dekho, sab has rahe hain!', 'Look at {detail}, everyone is laughing!'],
    ],
  },
  generic: {
    viv: [
      ['"{desc}" — iske hisaab se {detail} badalna padega.', '"{desc}" — {detail} must adjust around it.'],
      ['Jo hua hai, uske baad {detail} pehle sambhalna hai.', 'After what happened, {detail} comes first.'],
      ['Ghar is nayi baat ko {detail} se samajh raha hai.', 'The house is understanding this new thing through {detail}.'],
      ['Plan badla hai, par {detail} hamara sahara hai.', 'The plan changed, but {detail} is our support.'],
    ],
    bob: [
      ['New situation, new plan: {detail} first, jokes second.', 'New situation, new plan: {detail} first, jokes second.'],
      ['"{desc}" — okay, Team Srivastava adapts, {detail} included.', '"{desc}" — okay, Team Srivastava adapts, {detail} included.'],
      ['{detail} sorted; the rest of this event can queue up.', '{detail} sorted; the rest of this event can queue up.'],
      ['We bend, we do not break — {detail} is proof.', 'We bend, we do not break — {detail} is proof.'],
    ],
    mike: [
      ['Kya hua? {detail} dekho!', 'What happened? Look at {detail}!'],
      ['Mama, {detail} wala khel khelenge ab?', 'Mama, will we play the {detail} game now?'],
      ['Bada wala din, {detail} wala din!', 'Big day, {detail} day!'],
      ['Papa, {detail} paas aao, sab yahin hain.', 'Papa, come near {detail}, everyone is here.'],
    ],
  },
};

const PHASE_FLAVOUR: Record<string, LinePair[]> = {
  arrival: [
    ['Ye toh achanak hua — ', 'This happened suddenly — '],
    ['Suno suno, ', 'Listen listen, '],
  ],
  resolving: [
    ['Ab sab sambhal raha hai. ', 'Now everything is settling. '],
    ['Dheere dheere normal ho raha hai. ', 'Slowly it is becoming normal. '],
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

export function eventMockTurn(
  state: FamilyState, ev: WorldEvent, speaker: AgentId, recentOriginals: string[],
): EventMockTurn {
  const details = DETAILS[ev.kind];
  const templates = LINES[ev.kind][speaker];
  const sickName = ev.subject ? state.agents[ev.subject].name : 'Mike';
  const fill = (text: string, detail: string) => text
    .replaceAll('{name}', ev.visitorName ?? 'Guest')
    .replaceAll('{prop}', ev.propLabel ?? 'pet')
    .replaceAll('{sick}', sickName)
    .replaceAll('{desc}', ev.description)
    .replaceAll('{detail}', detail);

  // Template × detail rotation, skipping anything recently said.
  const recent = new Set(recentOriginals.map((s) => s.toLowerCase()));
  let chosen: LinePair | null = null;
  for (let attempt = 0; attempt < templates.length * details.length; attempt++) {
    const idx = ev.turnsElapsed + attempt;
    const template = templates[Math.floor(idx / 3) % templates.length];
    const detail = details[idx % details.length];
    const pair: LinePair = [fill(template[0], detail), fill(template[1], detail)];
    if (!recent.has(pair[0].toLowerCase())) { chosen = pair; break; }
  }
  chosen ??= [fill(templates[0][0], details[ev.turnsElapsed % details.length]),
    fill(templates[0][1], details[ev.turnsElapsed % details.length])];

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
    mike: `${anchor}! ${detail} mera wala!`,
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
      language: speaker === 'bob' ? 'English-Hindi' : 'Hindi mix',
    },
    moves, thoughts, plans, moods,
    topic: `${ev.kind}: ${ev.description}`.slice(0, 80),
    tone: ev.kind === 'festival' || ev.kind === 'pet' ? 'playful'
      : ev.kind === 'illness' || ev.kind === 'power' ? 'busy' : 'warm',
  };
}
