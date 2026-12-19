import type { AgentId, FamilyState } from './types.js';

/**
 * Anti-repetition + topic progression.
 *
 * Live feedback was not exact duplicates — it was semantic circling:
 * eight turns around "loket / khana" with near-identical corrections.
 * Exact-match dedupe cannot see that. This module measures content-word
 * overlap (Jaccard / containment / TF-cosine), keyword saturation across
 * recent turns (the same nouns keep coming back), and repeated phrases,
 * so a fresh line must actually move the conversation somewhere new.
 * It also owns the conversation arc: a topic lives 4–7 turns, then the
 * family must pivot — drawn from needs, plans, world, money, goals, or
 * the time of day — instead of orbiting one subject forever.
 */

const STOPWORDS = new Set([
  // English function words
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'so', 'of', 'to', 'in', 'on', 'at',
  'for', 'with', 'is', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'this', 'that',
  'i', 'you', 'he', 'she', 'we', 'they', 'me', 'my', 'your', 'our', 'his', 'her',
  'will', 'would', 'can', 'could', 'should', 'do', 'does', 'did', 'have', 'has', 'had',
  'not', 'no', 'yes', 'just', 'now', 'one', 'two', 'all', 'very', 'too', 'also',
  // Roman Hindi function words
  'hai', 'hain', 'tha', 'thi', 'the', 'ka', 'ki', 'ke', 'ko', 'mein', 'se', 'par',
  'aur', 'bhi', 'nahi', 'nahin', 'kya', 'ye', 'yeh', 'wo', 'woh', 'main', 'tum',
  'aap', 'hum', 'mera', 'meri', 'mere', 'tera', 'uska', 'iska', 'kar', 'karo',
  'raha', 'rahi', 'rahe', 'gaya', 'gayi', 'hoga', 'hogi', 'na', 'toh', 'hi',
  'ab', 'phir', 'bas', 'arre', 'arey', 'acha', 'achha', 'theek', 'okay', 'ok',
  'wala', 'wali', 'wale', 'liye', 'saath', 'baad', 'pehle', 'kyun', 'kyunki',
  'jab', 'tab', 'kaise', 'kahan', 'kab', 'kuch', 'sab', 'bahut', 'thoda',
  // Devanagari function words
  'है', 'हैं', 'था', 'थी', 'का', 'की', 'के', 'को', 'में', 'से', 'पर', 'और', 'भी',
  'नहीं', 'क्या', 'यह', 'वह', 'मैं', 'तुम', 'आप', 'हम', 'मेरा', 'मेरी', 'कर',
  'रहा', 'रही', 'गया', 'अब', 'फिर', 'बस', 'ना', 'तो', 'ही', 'लिए', 'साथ',
]);

/** Fold spelling variants so khaana/khana, baat/bat compare equal-ish. */
export function normalizeToken(token: string): string {
  return token
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/(.)\1+/g, '$1')
    .replace(/h(?=[bcdfgjkpst])/, ''); // khana->kana, bhi handled by stopwords
}

export function contentTokens(text: string): string[] {
  const raw = text.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').split(/\s+/);
  const out: string[] = [];
  for (const t of raw) {
    if (!t || t.length < 3 || STOPWORDS.has(t)) continue;
    const n = normalizeToken(t);
    if (n.length >= 3 && !STOPWORDS.has(n)) out.push(n);
  }
  return out;
}

export function tokenSet(text: string): Set<string> {
  return new Set(contentTokens(text));
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Fraction of the smaller set contained in the larger (short-line repeats). */
export function containment(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / Math.min(a.size, b.size);
}

export function tfCosine(aText: string, bText: string): number {
  const freq = (text: string) => {
    const m = new Map<string, number>();
    for (const t of contentTokens(text)) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  };
  const a = freq(aText); const b = freq(bText);
  if (!a.size || !b.size) return 0;
  let dot = 0; let na = 0; let nb = 0;
  for (const [t, n] of a) { na += n * n; dot += n * (b.get(t) ?? 0); }
  for (const n of b.values()) nb += n * n;
  return dot / Math.sqrt(na * nb);
}

/** Combined similarity: catches paraphrase, subset, and reordered repeats. */
export function lineSimilarity(a: string, b: string): number {
  const sa = tokenSet(a); const sb = tokenSet(b);
  if (!sa.size || !sb.size) {
    return a.trim().toLowerCase() === b.trim().toLowerCase() ? 1 : 0;
  }
  return Math.max(jaccard(sa, sb), containment(sa, sb) * 0.85, tfCosine(a, b));
}

export interface RecentLine { speaker: string; original: string }

/** Content words that keep coming back across recent turns. */
export function overusedWords(recent: RecentLine[], limit = 8): { word: string; lines: number }[] {
  const counts = new Map<string, number>();
  for (const line of recent) {
    for (const t of tokenSet(line.original)) counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, lines]) => ({ word, lines }));
}

/** Repeated two-word content phrases (noun+verb combos) in recent turns. */
export function repeatedPhrases(recent: RecentLine[], limit = 6): string[] {
  const counts = new Map<string, number>();
  for (const line of recent) {
    const toks = contentTokens(line.original);
    const seen = new Set<string>();
    for (let i = 0; i + 1 < toks.length; i++) seen.add(`${toks[i]} ${toks[i + 1]}`);
    for (const p of seen) counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([p]) => p);
}

export interface LineAssessment {
  nearDuplicate: boolean;
  /** Highest similarity vs any recent line (0..1). */
  similarity: number;
  /** The recent line it most resembles. */
  against: string | null;
  /** Candidate words already saturated across recent turns. */
  saturatedWords: string[];
  reason: 'ok' | 'exact' | 'semantic' | 'saturated-keywords' | 'repeated-phrase';
}

/**
 * Is this candidate a repeat in spirit? Checks, against the last ~12
 * lines: exact match, high token overlap (stricter for the same
 * speaker), keyword saturation (two+ words that already appeared in
 * 3+ recent lines — the loket/khana orbit), and repeated phrases.
 * Mike is a toddler: one saturated word is characterful, so he gets
 * a higher bar; the adults must redirect him instead of echoing.
 */
export function assessLine(
  candidate: string,
  speaker: AgentId | string,
  recent: RecentLine[],
  opts: { ignoreWords?: string[]; checkSaturation?: boolean } = {},
): LineAssessment {
  const window = recent.slice(-12);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, ' ').trim();
  if (window.some((l) => norm(l.original) === norm(candidate))) {
    return { nearDuplicate: true, similarity: 1, against: candidate, saturatedWords: [], reason: 'exact' };
  }
  let similarity = 0;
  let against: string | null = null;
  let sameSpeakerSimilarity = 0;
  for (const line of window) {
    const sim = lineSimilarity(candidate, line.original);
    if (sim > similarity) { similarity = sim; against = line.original; }
    if (line.speaker === speaker) sameSpeakerSimilarity = Math.max(sameSpeakerSimilarity, sim);
  }
  const ignore = new Set((opts.ignoreWords ?? []).flatMap((w) => contentTokens(w)));
  const saturated = (opts.checkSaturation ?? true)
    ? overusedWords(window).map((o) => o.word)
        .filter((w) => !ignore.has(w) && tokenSet(candidate).has(w))
    : [];
  const phrases = repeatedPhrases(window);
  const candToks = contentTokens(candidate);
  const candPhrases = new Set<string>();
  for (let i = 0; i + 1 < candToks.length; i++) candPhrases.add(`${candToks[i]} ${candToks[i + 1]}`);
  const phraseRepeat = phrases.some((p) => candPhrases.has(p));

  const simThreshold = speaker === 'mike' ? 0.62 : 0.5;
  const sameThreshold = speaker === 'mike' ? 0.55 : 0.42;
  const saturatedLimit = speaker === 'mike' ? 3 : 2;
  if (similarity >= simThreshold || sameSpeakerSimilarity >= sameThreshold) {
    return { nearDuplicate: true, similarity, against, saturatedWords: saturated, reason: 'semantic' };
  }
  if (saturated.length >= saturatedLimit) {
    return { nearDuplicate: true, similarity, against, saturatedWords: saturated, reason: 'saturated-keywords' };
  }
  if (phraseRepeat && similarity >= 0.3) {
    return { nearDuplicate: true, similarity, against, saturatedWords: saturated, reason: 'repeated-phrase' };
  }
  return { nearDuplicate: false, similarity, against, saturatedWords: saturated, reason: 'ok' };
}

// ---------------------------------------------------------------------------
// Conversation arc: topics have a lifespan, then pivot.
// ---------------------------------------------------------------------------

export const INTENTS = [
  'ask a genuine question', 'make a small joke', 'propose a plan',
  'voice a mild disagreement', 'show affection', 'notice something new',
  'remember something from before', 'tease gently', 'ask for help',
  'share a worry', 'celebrate a tiny win', 'change the subject playfully',
] as const;

/** Rotate communicative intent so every turn is not the same speech act. */
export function intentForBeat(beat: number, speaker: AgentId): string {
  const offset = speaker === 'viv' ? 0 : speaker === 'bob' ? 4 : 8;
  return INTENTS[(beat + offset) % INTENTS.length];
}

/** A topic lives 4–7 turns (deterministic per topic), then must pivot. */
export function topicLifespan(topic: string): number {
  let h = 0;
  for (const c of topic.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return 4 + (h % 4);
}

export interface TopicDirective {
  /** True when the current topic has outlived its lifespan. */
  pivot: boolean;
  currentTopic: string | null;
  turnsOnTopic: number;
  lifespan: number;
  /** Suggested fresh subject when pivoting (or a new angle on an event). */
  suggestedTopic: string;
  intent: string;
  avoidWords: string[];
  avoidPhrases: string[];
}

/** Fresh subjects drawn from the family's actual state, not a fixed list. */
export function pivotCandidates(state: FamilyState): string[] {
  const out: string[] = [];
  const agents = Object.values(state.agents);
  const neediest = [...agents].sort((a, b) =>
    Math.min(a.needs.energy, a.needs.hunger, a.needs.affection, a.needs.fun) -
    Math.min(b.needs.energy, b.needs.hunger, b.needs.affection, b.needs.fun))[0];
  const lowNeed = (Object.entries(neediest.needs) as [string, number][])
    .sort((a, b) => a[1] - b[1])[0][0];
  out.push(`${neediest.name}'s ${lowNeed} — what would actually help right now`);
  for (const a of agents) if (a.plan) out.push(`${a.name}'s plan: ${a.plan}`);
  const goal = [...state.goals].sort((a, b) => a.progress - b.progress)[0];
  if (goal) out.push(`the goal "${goal.title}" (${Math.round(goal.progress)}%) — one small step`);
  const person = state.world[(state.beatCount ?? 0) % Math.max(1, state.world.length)];
  if (person) out.push(`${person.name} (${person.relation}) — ${person.note}`);
  out.push(state.economy.balance < 100000
    ? 'money is tight this month — one careful, kind decision'
    : 'the house fund and the garden house — dreaming a little');
  out.push(state.hour >= 21 || state.hour < 5
    ? 'winding down for the night, tomorrow\'s first small thing'
    : state.hour < 10
      ? 'the morning ahead — school, work, and Mike\'s energy'
      : 'something outside the house: weather, neighbours, the street');
  out.push('a small memory from move-in day, told a new way');
  out.push('Mike learning a new word or skill — encourage him');
  return out;
}

export function topicDirective(
  state: FamilyState,
  speaker: AgentId,
  recent: RecentLine[],
  opts: { eventAnchored?: boolean } = {},
): TopicDirective {
  const conv = state.conversation;
  const currentTopic = conv?.topic ?? state.lastTopic ?? null;
  const turnsOnTopic = conv?.turnsOnTopic ?? 0;
  const lifespan = currentTopic ? topicLifespan(currentTopic) : 5;
  const beat = state.beatCount ?? 0;
  const candidates = pivotCandidates(state).filter(
    (c) => !currentTopic || lineSimilarity(c, currentTopic) < 0.35,
  );
  const suggestedTopic = candidates[beat % Math.max(1, candidates.length)]
    ?? 'something completely new in the house';
  return {
    // God-mode arcs stay dominant; pivot becomes "new angle", handled
    // by the caller. Ordinary topics must move on after their lifespan.
    pivot: !opts.eventAnchored && !!currentTopic && turnsOnTopic >= lifespan,
    currentTopic,
    turnsOnTopic,
    lifespan,
    suggestedTopic,
    intent: intentForBeat(beat, speaker),
    avoidWords: overusedWords(recent).map((o) => o.word),
    avoidPhrases: repeatedPhrases(recent),
  };
}

/** Record the topic a turn actually landed on; resets the arc on pivot. */
export function recordTopic(state: FamilyState, topic: string): void {
  const prev = state.conversation;
  const same = prev?.topic
    ? lineSimilarity(prev.topic, topic) >= 0.35
      || prev.topic.toLowerCase() === topic.toLowerCase()
    : false;
  const recentTopics = [...(prev?.recentTopics ?? [])];
  if (prev?.topic && !same && !recentTopics.includes(prev.topic)) {
    recentTopics.push(prev.topic);
  }
  state.conversation = {
    topic,
    turnsOnTopic: same ? (prev?.turnsOnTopic ?? 0) + 1 : 1,
    topicStartedBeat: same ? (prev?.topicStartedBeat ?? state.beatCount ?? 0) : (state.beatCount ?? 0),
    recentTopics: recentTopics.slice(-8),
  };
}
