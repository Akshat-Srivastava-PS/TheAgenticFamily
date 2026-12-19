export type AgentId = 'viv' | 'bob' | 'mike';
export type Room = 'kitchen' | 'living' | 'bedroom' | 'kids' | 'bathroom' | 'garden' | 'outside';

export interface Traits { warmth: number; patience: number; curiosity: number; order: number; playfulness: number; ambition: number }
export interface Needs { energy: number; hunger: number; affection: number; autonomy: number; fun: number }
export interface Skill { name: string; level: number; xp: number }
export interface Goal { id: string; owner: AgentId | 'family'; title: string; progress: number }

export interface AgentState {
  id: AgentId; name: string; role: string; ageYears: number;
  traits: Traits; needs: Needs; skills: Skill[];
  relationships: Record<string, number>; // -100..100
  mood: string; room: Room; thought: string; plan: string;
  languagePreference: string;
}

export interface MemoryItem {
  id: string; agent: AgentId; day: number; text: string;
  importance: number; // 0..1
  valence: number;    // -1..1
  createdAt: number;  // sim timestamp (day*24+hour)
}
export interface Lesson { id: string; agent: AgentId; day: number; text: string; strength: number }
export interface LexiconEntry { word: string; meaning: string; coinedBy: string; day: number }
export interface LedgerEntry { id: string; day: number; label: string; amount: number; category: string }
export interface Utterance {
  id?: string; beat?: number;
  speaker: AgentId | 'world'; original: string; translation: string;
  language: string; thought?: string; room: Room; hour: number;
}
export interface DayRecord { day: number; title: string; summary: string; warmth: number; tension: number; utterances: Utterance[] }
export interface WorldPerson { name: string; relation: string; place: string; relationship: number; note: string }

export interface Economy {
  balance: number; savingsGoal: number; savedForHouse: number;
  monthly: { vivSalary: number; bobSalary: number; rent: number; bills: number; groceries: number; schoolFees: number };
  ledger: LedgerEntry[];
}

export interface FamilyState {
  day: number; hour: number; minute?: number; weather: string; warmth: number; tension: number;
  beatCount?: number; lastBeatAt?: string | null; lastBeatSource?: string | null; lastTopic?: string | null;
  /** Sanitized reason the LLM path last failed (null when it last worked). */
  lastLlmError?: string | null;
  agents: Record<AgentId, AgentState>;
  goals: Goal[]; economy: Economy;
  memories: MemoryItem[]; lessons: Lesson[]; lexicon: LexiconEntry[];
  days: DayRecord[]; world: WorldPerson[];
  queuedEvents: string[]; whisper: string | null; paused: boolean;
  today: Utterance[];
}
