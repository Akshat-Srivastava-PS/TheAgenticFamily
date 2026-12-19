import { voicePlan } from '../engine/tts-text.js';
import type { AgentId } from '../engine/types.js';

/**
 * Realistic family voices.
 *
 * Primary: server-synthesized neural audio (POST /api/tts — Edge Hindi
 * neural voices, Piper fallback server-side), played through WebAudio
 * so bubble/caption timing syncs to the ACTUAL audio duration, and so
 * the audio can be captured for session recording / streaming via
 * getVoicesStream() (speechSynthesis audio cannot be captured).
 *
 * Audio for upcoming lines is prefetched while the current line plays,
 * so turns run back-to-back. If synthesis fails (offline, provider
 * down), we fall back to improved speechSynthesis: Devanagari text +
 * a hi-IN voice when the device has one, per-character pitch/rate.
 *
 * Browsers block audio before a user gesture: voices start only after
 * the tap-to-enable button (toggleVoices).
 */

let enabled = false;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let captureDest: MediaStreamAudioDestinationNode | null = null;
let currentSource: AudioBufferSourceNode | null = null;

export const voicesEnabled = () => enabled;

function ensureContext(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);
    captureDest = ctx.createMediaStreamDestination();
    master.connect(captureDest);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Stream of the family's voices, for recording/stream mixing. */
export function getVoicesStream(): MediaStream | null {
  return captureDest?.stream ?? null;
}

export function toggleVoices(): boolean {
  enabled = !enabled;
  if (enabled) ensureContext();
  else stopSpeaking();
  return enabled;
}

export function stopSpeaking(): void {
  try { currentSource?.stop(); } catch { /* already stopped */ }
  currentSource = null;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

interface FetchedAudio {
  buffer: AudioBuffer;
  playbackRate: number;
  provider: string;
}
const audioCache = new Map<string, Promise<FetchedAudio | null>>();
const CACHE_MAX = 60;
const keyOf = (speaker: AgentId, text: string, mikeAge: number) =>
  `${speaker}|${text}|${Math.round(mikeAge * 2) / 2}`;

/** Fetch + decode one line's audio (cached). Null = use fallback voice. */
export function fetchLineAudio(
  speaker: AgentId,
  text: string,
  mikeAge = 2,
  mood = '',
): Promise<FetchedAudio | null> {
  const key = keyOf(speaker, text, mikeAge);
  const existing = audioCache.get(key);
  if (existing) return existing;
  const work = (async (): Promise<FetchedAudio | null> => {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ speaker, text, mikeAge, mood }),
      });
      if (!res.ok) return null;
      const playbackRate = Number(res.headers.get('x-tts-playback-rate') ?? 1) || 1;
      const provider = res.headers.get('x-tts-provider') ?? 'server';
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength < 500) return null;
      const buffer = await ensureContext().decodeAudioData(bytes);
      return { buffer, playbackRate, provider };
    } catch {
      return null;
    }
  })();
  audioCache.set(key, work);
  if (audioCache.size > CACHE_MAX) {
    const oldest = audioCache.keys().next().value;
    if (oldest && oldest !== key) audioCache.delete(oldest);
  }
  // Don't cache failures forever: a later line may succeed.
  void work.then((r) => { if (!r) audioCache.delete(key); });
  return work;
}

/** Prefetch audio for lines waiting in the playback queue. */
export function prefetchVoices(
  lines: { speaker: string; original: string }[],
  mikeAge = 2,
): void {
  if (!enabled) return;
  for (const line of lines.slice(0, 3)) {
    if (line.speaker === 'viv' || line.speaker === 'bob' || line.speaker === 'mike') {
      void fetchLineAudio(line.speaker, line.original, mikeAge);
    }
  }
}

function speakFallback(speaker: AgentId, text: string, mikeAge: number, mood: string): number {
  if (!('speechSynthesis' in window)) return 0;
  const plan = voicePlan(speaker, text, mikeAge, mood);
  const utter = new SpeechSynthesisUtterance(plan.spokenText);
  utter.lang = plan.synthLang;
  utter.pitch = plan.synthPitch;
  utter.rate = plan.synthRate;
  const voices = speechSynthesis.getVoices();
  utter.voice =
    voices.find((v) => v.lang.toLowerCase() === plan.synthLang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(plan.synthLang.slice(0, 2))) ??
    voices.find((v) => /hi|hindi/i.test(`${v.lang} ${v.name}`)) ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null;
  speechSynthesis.cancel();
  speechSynthesis.speak(utter);
  // Rough duration estimate for bubble sync.
  return Math.max(1.5, plan.spokenText.split(/\s+/).length / 2.2);
}

/**
 * Speak one line. Resolves with the audio duration in seconds (actual
 * decoded duration for server audio) so the caller can hold the speech
 * bubble/caption exactly as long as the voice plays. Resolves 0 when
 * voices are off.
 */
export async function speak(
  speaker: AgentId,
  text: string,
  mikeAge = 2,
  mood = '',
): Promise<number> {
  if (!enabled) return 0;
  stopSpeaking();
  const fetched = await fetchLineAudio(speaker, text, mikeAge, mood);
  if (!enabled) return 0;
  if (!fetched) return speakFallback(speaker, text, mikeAge, mood);
  const audioCtx = ensureContext();
  const source = audioCtx.createBufferSource();
  source.buffer = fetched.buffer;
  source.playbackRate.value = fetched.playbackRate;
  source.connect(master!);
  currentSource = source;
  source.start();
  return fetched.buffer.duration / fetched.playbackRate;
}
