import type { FamilyState } from './types.js';

/** Day 1 canon: "The Day Loket Went Up". */
export function seedState(): FamilyState {
  return {
    day: 1, hour: 19, minute: 0, beatCount: 0, lastBeatAt: null, lastBeatSource: null, lastTopic: null, weather: 'clear evening', warmth: 86, tension: 26, paused: false,
    whisper: null, queuedEvents: [], activeEvents: [], eventHistory: [], whisperState: null,
    agents: {
      viv: {
        id: 'viv', name: 'Viv', role: 'mother · schoolteacher', ageYears: 29,
        traits: { warmth: 82, patience: 68, curiosity: 74, order: 85, playfulness: 55, ambition: 70 },
        needs: { energy: 45, hunger: 40, affection: 70, autonomy: 35, fun: 50 },
        skills: [{ name: 'teaching', level: 6, xp: 40 }, { name: 'painting', level: 3, xp: 20 }, { name: 'cooking', level: 5, xp: 30 }],
        relationships: { bob: 78, mike: 95 }, mood: 'tired but softening', room: 'kitchen',
        thought: 'The sunny corner is mine. One painting a week, no excuses.',
        plan: 'Khichdi, bath for Mike, early night.', languagePreference: 'Hindi-English mix',
      },
      bob: {
        id: 'bob', name: 'Bob', role: 'father · software engineer (WFH)', ageYears: 31,
        traits: { warmth: 76, patience: 58, curiosity: 80, order: 42, playfulness: 88, ambition: 72 },
        needs: { energy: 55, hunger: 55, affection: 65, autonomy: 60, fun: 45 },
        skills: [{ name: 'coding', level: 7, xp: 55 }, { name: 'storytelling', level: 4, xp: 25 }, { name: 'fixing things', level: 3, xp: 15 }],
        relationships: { viv: 80, mike: 94 }, mood: 'apologetic, playful', room: 'living',
        thought: 'Dabba-nagar must fall tonight. Boxes first, laptop later.',
        plan: 'Clear boxes, blue-cup diplomacy, story for Mike.', languagePreference: 'English with Hindi jokes',
      },
      mike: {
        id: 'mike', name: 'Mike', role: 'child', ageYears: 2,
        traits: { warmth: 90, patience: 25, curiosity: 95, order: 10, playfulness: 97, ambition: 30 },
        needs: { energy: 35, hunger: 50, affection: 85, autonomy: 55, fun: 80 },
        skills: [{ name: 'words', level: 1, xp: 12 }, { name: 'climbing', level: 2, xp: 18 }],
        relationships: { viv: 96, bob: 93 }, mood: 'sleepy-proud', room: 'living',
        thought: 'Loket up. Mama see. Blue cup mine.',
        plan: 'Loket. Biscuit. Mama lap.', languagePreference: 'invented + first words',
      },
    },
    goals: [
      { id: 'g1', owner: 'family', title: 'Raise Mike curious and kind', progress: 13 },
      { id: 'g2', owner: 'viv', title: "Viv's small art studio", progress: 7 },
      { id: 'g3', owner: 'bob', title: 'Bigger house with a garden', progress: 5 },
      { id: 'g4', owner: 'mike', title: 'Learn 100 family words', progress: 5 },
      { id: 'g5', owner: 'family', title: 'Family trip to see the sea', progress: 0 },
    ],
    economy: {
      balance: 485000, savingsGoal: 2500000, savedForHouse: 125000,
      monthly: { vivSalary: 55000, bobSalary: 220000, rent: 28000, bills: 9000, groceries: 24000, schoolFees: 8000 },
      ledger: [{ id: 'led-seed', day: 1, label: 'Opening balance (move-in)', amount: 485000, category: 'opening' }],
    },
    memories: [
      { id: 'm1', agent: 'viv', day: 1, text: 'Bob hid in a work call and left the mental load and biscuit duty to me; he apologised and cleared the boxes.', importance: 0.85, valence: -0.3, createdAt: 24 },
      { id: 'm2', agent: 'bob', day: 1, text: 'I named the unpacked boxes dabba-nagar. Viv was hurt; clearing them helped more than jokes.', importance: 0.8, valence: 0.1, createdAt: 24 },
      { id: 'm3', agent: 'mike', day: 1, text: 'Mama loket up! Blue cup mine. Khichdi on floor cushions.', importance: 0.9, valence: 0.8, createdAt: 24 },
    ],
    lessons: [
      { id: 'l1', agent: 'bob', day: 1, text: 'When Viv goes quiet, help first, joke later.', strength: 0.5 },
      { id: 'l2', agent: 'viv', day: 1, text: 'Ask for the sunny corner out loud; it works.', strength: 0.45 },
    ],
    lexicon: [
      { word: 'golu-molu', meaning: "Viv's pet name for Mike", coinedBy: 'Viv', day: 1 },
      { word: 'loket', meaning: "Mike's toy rocket; anything that flies up", coinedBy: 'Mike', day: 1 },
      { word: 'dabba-nagar', meaning: 'Box City — the unpacked moving boxes', coinedBy: 'Bob', day: 1 },
    ],
    days: [{
      day: 1, title: 'The Day Loket Went Up', warmth: 86, tension: 26,
      summary: 'The family moved into a small new house among unpacked boxes Bob named dabba-nagar. Mike named the window and door and announced "Mama loket up!" Viv was hurt that Bob hid in a work call; Mike tantrummed over the blue cup; Bob apologised and cleared boxes; Viv claimed the sunny painting corner; khichdi on floor cushions.',
      utterances: [
        { speaker: 'mike', original: 'Mama loket up!', translation: 'Mama, the rocket went up!', language: 'Mike-ish', room: 'living', hour: 17, thought: 'Loket up. Mama see.' },
        { speaker: 'viv', original: 'Golu-molu, khana kha lo pehle.', translation: 'Golu-molu, eat first.', language: 'Hindi mix', room: 'kitchen', hour: 19, thought: 'Sleepy baby, full tummy, then bath.' },
        { speaker: 'bob', original: 'Dabba-nagar falls tonight, promise.', translation: 'Box City falls tonight, promise.', language: 'English-Hindi', room: 'living', hour: 19, thought: 'Boxes first, laptop later.' },
      ],
    }],
    world: [
      { name: 'Principal Sharma', relation: "Viv's school principal", place: 'school', relationship: 40, note: 'Values Viv; watches punctuality.' },
      { name: 'Priya (colleague)', relation: "Bob's teammate", place: 'work calls', relationship: 55, note: 'Covers for Bob; expects the same.' },
      { name: 'Aunty Rosa', relation: 'neighbour', place: 'next door', relationship: 35, note: 'Brought idli on move-in day.' },
      { name: 'Dadi', relation: "Bob's mother", place: 'another city', relationship: 70, note: 'Video-calls on Sundays; may visit.' },
      { name: 'Ramu bhaiya', relation: 'market vendor', place: 'market', relationship: 45, note: 'Saves the good mangoes for Viv.' },
    ],
    today: [],
  };
}
