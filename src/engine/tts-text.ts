/**
 * Speech text preparation, shared by server synthesis and client fallback.
 *
 * The family speaks pure English (Indian-English accent). The
 * transliteration helpers below are retained harmless/unused for
 * legacy text; voicePlan always plans English synthesis.
 */
import type { AgentId } from './types.js';

const DEVANAGARI = /[\u0900-\u097F]/;

/** Words that mark a Roman-script line as Hinglish rather than English. */
const HINGLISH_MARKERS = new Set([
  'hai', 'hain', 'nahi', 'nahin', 'kya', 'kyun', 'kyunki', 'arre', 'arey',
  'acha', 'accha', 'theek', 'thik', 'bahut', 'bohot', 'mera', 'meri', 'mere',
  'tera', 'tum', 'tumko', 'aap', 'hum', 'main', 'mein', 'mujhe', 'mujhko',
  'ko', 'ka', 'ki', 'ke', 'se', 'par', 'bhi', 'toh', 'to', 'aur', 'lekin',
  'matlab', 'chalo', 'dekho', 'sunno', 'suno', 'bolo', 'karo', 'karna',
  'gaya', 'gayi', 'aaya', 'aayi', 'raha', 'rahi', 'rahe', 'hoga', 'hogi',
  'chahiye', 'wala', 'wali', 'beta', 'mama', 'papa', 'dadi', 'nani', 'dada',
  'ghar', 'khana', 'paani', 'pani', 'abhi', 'kal', 'aaj', 'phir', 'fir',
  'kuch', 'kuchh', 'sab', 'sabse', 'itna', 'itni', 'utna', 'kaise', 'kahan',
  'kab', 'kaun', 'kis', 'yeh', 'ye', 'woh', 'wo', 'is', 'us', 'ek', 'do',
  'teen', 'bada', 'badi', 'chhota', 'chhoti', 'naya', 'nayi', 'purana',
  'jaldi', 'dheere', 'saath', 'bina', 'liye', 'wala', 'khel', 'khelna',
  'loket', 'dabba', 'nagar', 'golu', 'molu', 'arre', 'wah', 'shabash',
]);

const ENGLISH_MARKERS = new Set([
  'the', 'is', 'are', 'was', 'were', 'you', 'your', 'yours', 'we', 'our',
  'i', 'it', 'its', 'this', 'that', 'with', 'for', 'and', 'but', 'not',
  'have', 'has', 'will', 'would', 'can', 'could', 'should', 'please',
  'thanks', 'thank', 'sorry', 'okay', 'ok', 'yes', 'no', 'what', 'when',
  'where', 'why', 'how', 'who', 'let', 'lets', "let's", 'go', 'going',
  'come', 'look', 'watch', 'time', 'today', 'tomorrow', 'morning',
  'evening', 'night', 'good', 'great', 'little', 'big', 'small',
]);

/** English loanwords kept in Latin inside a Hinglish line. */
const KEEP_LATIN = new Set([
  'standup', 'meeting', 'meetings', 'laptop', 'phone', 'school', 'office',
  'kitchen', 'garden', 'rocket', 'table', 'spoon', 'spoons', 'cup', 'blue',
  'box', 'boxes', 'work', 'call', 'email', 'deadline', 'project', 'team',
  'manager', 'client', 'code', 'bug', 'deploy', 'salary', 'rent', 'bank',
  'market', 'park', 'train', 'bus', 'car', 'bike', 'photo', 'video',
  'youtube', 'stream', 'live', 'online', 'wifi', 'charger', 'battery',
  'breakfast', 'lunch', 'dinner', 'coffee', 'chai', 'biscuit', 'biscuits',
  'chocolate', 'ice', 'cream', 'cake', 'birthday', 'party', 'holiday',
  'trip', 'sea', 'beach', 'mountain', 'rain', 'weather', 'doctor',
  'hospital', 'medicine', 'fever', 'sleep', 'dream', 'story', 'book',
  'toy', 'toys', 'ball', 'game', 'play', 'please', 'sorry', 'thanks',
  'thank', 'okay', 'ok', 'yes', 'hello', 'hi', 'bye', 'good', 'morning',
  'night', 'love', 'happy', 'sad', 'angry', 'tired', 'hungry', 'ready',
  'wait', 'stop', 'go', 'come', 'look', 'see', 'wow', 'super', 'best',
]);

/** Common Hinglish words with irregular spelling/schwa deletion. */
const WORD_MAP: Record<string, string> = {
  hai: 'है', hain: 'हैं', nahi: 'नहीं', nahin: 'नहीं', kya: 'क्या',
  kyun: 'क्यों', kyunki: 'क्योंकि', arre: 'अरे', arey: 'अरे', acha: 'अच्छा',
  accha: 'अच्छा', theek: 'ठीक', thik: 'ठीक', bahut: 'बहुत', bohot: 'बहुत',
  mera: 'मेरा', meri: 'मेरी', mere: 'मेरे', tera: 'तेरा', tum: 'तुम',
  tumko: 'तुमको', aap: 'आप', hum: 'हम', main: 'मैं', mein: 'में',
  mujhe: 'मुझे', mujhko: 'मुझको', ko: 'को', ka: 'का', ki: 'की', ke: 'के',
  se: 'से', par: 'पर', bhi: 'भी', toh: 'तो', aur: 'और', lekin: 'लेकिन',
  matlab: 'मतलब', chalo: 'चलो', dekho: 'देखो', suno: 'सुनो', bolo: 'बोलो',
  karo: 'करो', karna: 'करना', karta: 'करता', karti: 'करती', karte: 'करते',
  gaya: 'गया', gayi: 'गयी', aaya: 'आया', aayi: 'आयी', raha: 'रहा',
  rahi: 'रही', rahe: 'रहे', hoga: 'होगा', hogi: 'होगी', hota: 'होता',
  hoti: 'होती', chahiye: 'चाहिए', wala: 'वाला', wali: 'वाली', beta: 'बेटा',
  mama: 'मामा', papa: 'पापा', dadi: 'दादी', nani: 'नानी', dada: 'दादा',
  ghar: 'घर', khana: 'खाना', paani: 'पानी', pani: 'पानी', abhi: 'अभी',
  kal: 'कल', aaj: 'आज', phir: 'फिर', fir: 'फिर', kuch: 'कुछ', kuchh: 'कुछ',
  sab: 'सब', sabse: 'सबसे', itna: 'इतना', itni: 'इतनी', utna: 'उतना',
  kaise: 'कैसे', kahan: 'कहाँ', kab: 'कब', kaun: 'कौन', yeh: 'यह',
  ye: 'ये', woh: 'वह', wo: 'वो', ek: 'एक', do: 'दो', teen: 'तीन',
  bada: 'बड़ा', badi: 'बड़ी', chhota: 'छोटा', chhoti: 'छोटी', naya: 'नया',
  nayi: 'नयी', purana: 'पुराना', jaldi: 'जल्दी', dheere: 'धीरे',
  saath: 'साथ', bina: 'बिना', liye: 'लिए', khel: 'खेल', khelna: 'खेलना',
  loket: 'लोकेट', dabba: 'डब्बा', nagar: 'नगर', golu: 'गोलू', molu: 'मोलू',
  wah: 'वाह', shabash: 'शाबाश', saaman: 'सामान', saman: 'सामान',
  tod: 'तोड़', dega: 'देगा', degi: 'देगी', dunga: 'दूँगा', dungi: 'दूँगी',
  chhod: 'छोड़', sakta: 'सकता', sakti: 'सकती', lagta: 'लगता',
  lagti: 'लगती', bolta: 'बोलता', bolti: 'बोलती', sunta: 'सुनता',
  dekhta: 'देखता', dekhti: 'देखती', aata: 'आता', aati: 'आती',
  jaata: 'जाता', jaati: 'जाती', khata: 'खाता', khaana: 'खाना',
  pehle: 'पहले', baad: 'बाद', upar: 'ऊपर', neeche: 'नीचे', andar: 'अंदर',
  bahar: 'बाहर', yahan: 'यहाँ', wahan: 'वहाँ', idhar: 'इधर', udhar: 'उधर',
  thoda: 'थोड़ा', thodi: 'थोड़ी', zyada: 'ज़्यादा', kam: 'कम', bas: 'बस',
  sirf: 'सिर्फ़', bilkul: 'बिल्कुल', shayad: 'शायद', zaroor: 'ज़रूर',
  phirse: 'फिर से', dobara: 'दोबारा', hamesha: 'हमेशा', kabhi: 'कभी',
  roz: 'रोज़', subah: 'सुबह', shaam: 'शाम', raat: 'रात', din: 'दिन',
  haath: 'हाथ', pair: 'पैर', aankh: 'आँख', kaan: 'कान', naak: 'नाक',
  munh: 'मुँह', sir: 'सिर', pet: 'पेट', dil: 'दिल', mann: 'मन',
  dost: 'दोस्त', bhai: 'भाई', behen: 'बहन', bahan: 'बहन', maa: 'माँ',
  baap: 'बाप', bachcha: 'बच्चा', baccha: 'बच्चा', ladka: 'लड़का',
  ladki: 'लड़की', aadmi: 'आदमी', aurat: 'औरत', log: 'लोग',
  paisa: 'पैसा', paise: 'पैसे', rupaye: 'रुपये', mehenga: 'महँगा',
  sasta: 'सस्ता', kharidna: 'ख़रीदना', bechna: 'बेचना', lena: 'लेना',
  dena: 'देना', aana: 'आना', jaana: 'जाना', sona: 'सोना', uthna: 'उठना',
  baithna: 'बैठना', khada: 'खड़ा', chalna: 'चलना', daudna: 'दौड़ना',
  hasna: 'हँसना', rona: 'रोना', gaana: 'गाना', nachna: 'नाचना',
  padhna: 'पढ़ना', likhna: 'लिखना', samajhna: 'समझना', sochna: 'सोचना',
  bhoolna: 'भूलना', yaad: 'याद', pyaar: 'प्यार', pyar: 'प्यार',
  khushi: 'ख़ुशी', dukh: 'दुख', gussa: 'गुस्सा', darr: 'डर', dar: 'डर',
  thak: 'थक', bhookh: 'भूख', pyaas: 'प्यास', neend: 'नींद',
  garam: 'गरम', thanda: 'ठंडा', meetha: 'मीठा', namkeen: 'नमकीन',
  teekha: 'तीखा', khaata: 'खट्टा', sundar: 'सुंदर', pyara: 'प्यारा',
  pyari: 'प्यारी', mazedaar: 'मज़ेदार', mazaa: 'मज़ा', maza: 'मज़ा',
  kamaal: 'कमाल', badiya: 'बढ़िया', zabardast: 'ज़बरदस्त',
  ram: 'राम', duty: 'ड्यूटी', team: 'टीम', reporting: 'रिपोर्टिंग',
};

const CONSONANTS: [string, string][] = [
  ['chh', 'छ'], ['kh', 'ख'], ['gh', 'घ'], ['ch', 'च'], ['jh', 'झ'],
  ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'], ['sh', 'श'],
  ['zh', 'झ़'], ['ng', 'ङ'], ['ny', 'ञ'], ['tr', 'त्र'], ['gy', 'ज्ञ'],
  ['k', 'क'], ['g', 'ग'], ['j', 'ज'], ['t', 'त'], ['d', 'द'],
  ['n', 'न'], ['p', 'प'], ['b', 'ब'], ['m', 'म'], ['y', 'य'],
  ['r', 'र'], ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'],
  ['h', 'ह'], ['f', 'फ़'], ['z', 'ज़'], ['q', 'क़'], ['x', 'क्ष'],
  ['c', 'क'],
];
const VOWELS: [string, string, string][] = [
  // roman, independent, matra ('' = inherent schwa)
  ['aa', 'आ', 'ा'], ['ai', 'ऐ', 'ै'], ['au', 'औ', 'ौ'],
  ['ee', 'ई', 'ी'], ['ii', 'ई', 'ी'], ['oo', 'ऊ', 'ू'], ['uu', 'ऊ', 'ू'],
  ['a', 'अ', ''], ['e', 'ए', 'े'], ['i', 'इ', 'ि'], ['o', 'ओ', 'ो'],
  ['u', 'उ', 'ु'],
];

function matchAt<T extends [string, ...unknown[]]>(table: T[], word: string, i: number): T | null {
  for (const row of table) if (word.startsWith(row[0], i)) return row;
  return null;
}

/** Rule-based Roman Hinglish word -> Devanagari (dictionary first). */
export function transliterateWord(raw: string): string {
  const word = raw.toLowerCase();
  if (WORD_MAP[word]) return WORD_MAP[word];
  if (KEEP_LATIN.has(word)) return raw;
  let out = '';
  let i = 0;
  let pendingConsonant: string | null = null;
  const flushHalant = () => {
    if (pendingConsonant) { out += pendingConsonant + '्'; pendingConsonant = null; }
  };
  while (i < word.length) {
    const cons = matchAt(CONSONANTS, word, i);
    if (cons) {
      flushHalant();
      pendingConsonant = cons[1];
      i += cons[0].length;
      continue;
    }
    const vow = matchAt(VOWELS, word, i);
    if (vow) {
      const [roman, independent, matra] = vow;
      const isFinal = i + roman.length >= word.length;
      if (pendingConsonant) {
        // Final inherent schwa is dropped (ram -> राम, not रामा).
        out += pendingConsonant + (roman === 'a' && isFinal ? '' : matra);
        pendingConsonant = null;
      } else {
        out += independent;
      }
      i += roman.length;
      continue;
    }
    // Unknown char (digit etc.): flush and keep.
    flushHalant();
    out += word[i];
    i += 1;
  }
  flushHalant();
  return out;
}

/** Transliterate a Roman Hinglish line to Devanagari, keeping punctuation
 *  and English loanwords. Devanagari input passes through unchanged. */
export function transliterateHinglish(text: string): string {
  return text.replace(/[A-Za-z]+(?:-[A-Za-z]+)*/g, (token) =>
    token.split('-').map(transliterateWord).join('-'));
}

export type SpeechLanguage = 'hi' | 'en';

/** Decide whether a line should be spoken by the Hindi or English voice. */
export function detectSpeechLanguage(text: string): SpeechLanguage {
  if (DEVANAGARI.test(text)) return 'hi';
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (!words.length) return 'en';
  let hi = 0;
  let en = 0;
  for (const w of words) {
    if (HINGLISH_MARKERS.has(w)) hi += 1;
    if (ENGLISH_MARKERS.has(w)) en += 1;
  }
  // Any clear Hinglish marker wins: Hindi voices handle embedded English
  // loanwords far better than English voices handle Hinglish.
  if (hi > 0 && hi >= en / 2) return 'hi';
  return en > 0 ? 'en' : 'hi';
}

export interface VoicePlan {
  language: SpeechLanguage;
  /** Text actually sent to the synthesizer (Devanagari for Hindi). */
  spokenText: string;
  /** Microsoft Edge neural voice (server primary). */
  edgeVoice: string;
  /** Edge SSML prosody. */
  pitchHz: number;
  ratePct: number;
  /** Piper voice key (server fallback): which configured model to use. */
  piperVoice: 'female' | 'male';
  /** Piper length scale (>1 slower) and client playback-rate pitch lift. */
  lengthScale: number;
  playbackRate: number;
  /** Browser speechSynthesis fallback profile. */
  synthPitch: number;
  synthRate: number;
  synthLang: string;
}

/**
 * Per-character voice plan — pure English, Indian-English accent.
 * Viv: en-IN-NeerjaNeural (warm adult woman). Bob: en-IN-PrabhatNeural
 * (adult man). Mike: Neerja pitch-lifted, lift shrinking as he ages so
 * his voice matures with him (full lift at 2, none by ~13).
 *
 * Why Edge en-IN over Kokoro-82M / Cloudflare Aura: Neerja/Prabhat are
 * true neural voices with the accent this family would actually have,
 * free with no key, ~1.3s synthesis verified live, and server-side so
 * audio is capturable for recording/streaming. Kokoro sounds great in
 * English but means a ~90MB browser download + per-line phone CPU
 * inference (or a model Render's free 512MB cannot host), has no en-IN
 * or child voice. Aura is excellent but burns 1,364–2,727 neurons per
 * 1k chars from the same 10k/day free pool the LLM turns need — voices
 * would starve conversation within hours. Piper English voices remain
 * the offline fallback.
 */
export function voicePlan(
  speaker: AgentId,
  text: string,
  mikeAgeYears = 2,
  mood = '',
): VoicePlan {
  const language: SpeechLanguage = 'en';
  const spokenText = text;
  const excited = /excit|joy|happy|play|laugh|tantrum|angry|upset/i.test(mood);
  const calm = /calm|sleep|tired|sad|quiet/i.test(mood);
  const moodRate = excited ? 6 : calm ? -6 : 0;
  const moodPitch = excited ? 8 : calm ? -5 : 0;

  if (speaker === 'viv') {
    return {
      language, spokenText,
      edgeVoice: 'en-IN-NeerjaNeural',
      pitchHz: 2 + moodPitch, ratePct: -2 + moodRate,
      piperVoice: 'female', lengthScale: 1.05, playbackRate: 1,
      synthPitch: 1.1, synthRate: 0.98, synthLang: 'en-IN',
    };
  }
  if (speaker === 'bob') {
    return {
      language, spokenText,
      edgeVoice: 'en-IN-PrabhatNeural',
      pitchHz: -4 + moodPitch, ratePct: 0 + moodRate,
      piperVoice: 'male', lengthScale: 1.0, playbackRate: 1,
      synthPitch: 0.85, synthRate: 1.0, synthLang: 'en-IN',
    };
  }
  // Mike: childlike without caricature, maturing with age.
  const ageLift = Math.max(0, Math.min(1, (13 - mikeAgeYears) / 11));
  return {
    language, spokenText,
    edgeVoice: 'en-IN-NeerjaNeural',
    pitchHz: Math.round(48 * ageLift) + moodPitch,
    ratePct: 4 + moodRate,
    piperVoice: 'female', lengthScale: 0.92,
    playbackRate: 1 + 0.28 * ageLift,
    synthPitch: 1 + 0.9 * ageLift, synthRate: 0.95, synthLang: 'en-IN',
  };
}

/**
 * Fingerprint of exactly what audio a line should contain:
 * speaker + text + Mike's age bucket + mood. Shared by server
 * (x-tts-line-hash response header) and client (verifies before
 * playing), so stale/cached audio for a DIFFERENT line can never
 * be played under new captions. FNV-1a, synchronous both sides.
 */
export function lineFingerprint(
  speaker: AgentId, text: string, mikeAge = 2, mood = '',
): string {
  const input = `${speaker}|${text.trim()}|${Math.round(mikeAge * 2) / 2}|${mood}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}
