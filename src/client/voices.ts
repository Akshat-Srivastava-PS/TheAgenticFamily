import { lineFingerprint, voicePlan } from '../engine/tts-text.js';
import type { AgentId } from '../engine/types.js';

/**
 * Realistic family voices.
 *
 * Primary: server-synthesized neural audio (POST /api/tts — Edge en-IN
 * neural voices Neerja/Prabhat, Piper fallback server-side), played through WebAudio
 * so bubble/caption timing syncs to the ACTUAL audio duration, and so
 * the audio can be captured for session recording / streaming via
 * getVoicesStream() (speechSynthesis audio cannot be captured).
 *
 * Mobile playback hardening (the "text but no voice" bug class):
 * - The AudioContext is created AND resumed inside the tap gesture,
 *   with a silent unlock buffer, and we AWAIT the resume — starting a
 *   source on a still-suspended context schedules silent audio.
 * - 'interrupted' (mobile Chrome / iOS, after calls, tab switches,
 *   screen lock) is handled like 'suspended': re-resume on every
 *   speak, on visibilitychange/pageshow, and on any later tap while
 *   enabled-but-blocked.
 * - A generation token stops async races: a slow fetch for an old line
 *   can never stop/overlap the line that replaced it.
 * - Fetch has a timeout; failures fall back to speechSynthesis.
 * - Status is reported (off/starting/on/blocked) so the UI can show
 *   "tap again" instead of failing silently.
 */

export type VoiceStatus = 'off' | 'starting' | 'on' | 'blocked';

let enabled = false;
let status: VoiceStatus = 'off';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let captureDest: MediaStreamAudioDestinationNode | null = null;
let currentSource: AudioBufferSourceNode | null = null;
let speakGeneration = 0;
const statusListeners = new Set<(s: VoiceStatus) => void>();

export const voicesEnabled = () => enabled;
export const voiceStatus = () => status;
export function onVoiceStatus(cb: (s: VoiceStatus) => void): void {
  statusListeners.add(cb);
  cb(status);
}
function setStatus(next: VoiceStatus): void {
  if (status === next) return;
  status = next;
  for (const cb of statusListeners) cb(status);
}

function ensureContext(): AudioContext {
  if (!ctx) {
    const AC = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    ctx = new AC!();
    master = ctx.createGain();
    master.gain.value = 1;
    // Gentle compression so quiet neural lines stay audible on phones.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -24;
    comp.ratio.value = 4;
    master.connect(comp);
    comp.connect(ctx.destination);
    captureDest = ctx.createMediaStreamDestination();
    master.connect(captureDest);
    ctx.onstatechange = () => {
      if (!enabled) return;
      setStatus(ctx!.state === 'running' ? 'on' : 'blocked');
    };
  }
  return ctx;
}

/**
 * Resume and prove the context is actually running. Must be called
 * from a user gesture for the first unlock; later calls recover from
 * 'interrupted'/'suspended'. Returns true when audio can be heard.
 */
export async function resumeAudio(): Promise<boolean> {
  const audioCtx = ensureContext();
  if (audioCtx.state !== 'running') {
    try {
      await Promise.race([
        audioCtx.resume(),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch { /* fall through to state check */ }
  }
  if (audioCtx.state === 'running') {
    if (enabled) setStatus('on');
    return true;
  }
  if (enabled) setStatus('blocked');
  return false;
}

/** Silent buffer played inside the tap gesture to unlock mobile audio. */
function unlockWithSilentBuffer(): void {
  const audioCtx = ensureContext();
  try {
    const buffer = audioCtx.createBuffer(1, 1, 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(master!);
    source.start(0);
  } catch { /* resume() below is the real unlock */ }
}

/**
 * Toggle voices. Enabling happens inside the tap gesture: create,
 * unlock, await resume. If the browser still refuses, status becomes
 * 'blocked' and the UI tells the user to tap again.
 */
export async function toggleVoices(): Promise<boolean> {
  if (enabled && status === 'blocked') {
    // A tap while blocked is a retry, not a mute.
    unlockWithSilentBuffer();
    await resumeAudio();
    return enabled;
  }
  enabled = !enabled;
  try { localStorage.setItem('agentic-family-voices', enabled ? 'on' : 'off'); } catch { /* private mode */ }
  if (enabled) {
    setStatus('starting');
    unlockWithSilentBuffer();
    const ok = await resumeAudio();
    if (!ok) setStatus('blocked');
    // Warm speechSynthesis voices list (Android populates async).
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
  } else {
    stopSpeaking();
    setStatus('off');
  }
  return enabled;
}

/** True if the user had voices on before a refresh (needs one tap). */
export function voicesWereOn(): boolean {
  try { return localStorage.getItem('agentic-family-voices') === 'on'; } catch { return false; }
}

// Recover from interruptions: tab switch, screen lock, phone call.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && enabled) void resumeAudio();
  });
  window.addEventListener('pageshow', () => {
    if (enabled) void resumeAudio();
  });
  // Desktop Chrome/Safari: refocusing the window, or switching output
  // device (headphones/Bluetooth), can suspend/interrupt the context.
  window.addEventListener('focus', () => {
    if (enabled) void resumeAudio();
  });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (enabled) void resumeAudio();
  });
  // Any tap while enabled-but-blocked retries the unlock (gesture).
  window.addEventListener('pointerdown', () => {
    if (enabled && status === 'blocked') {
      unlockWithSilentBuffer();
      void resumeAudio();
    }
  });
}

/** Stream of the family's voices, for recording/stream mixing. */
export function getVoicesStream(): MediaStream | null {
  return captureDest?.stream ?? null;
}

/** Invalidate a still-fetching speak() so its audio never starts late
 *  (e.g. after the caller gave up waiting and moved on). */
export function cancelPendingSpeak(): void {
  speakGeneration++;
}

export function stopSpeaking(): void {
  speakGeneration++;
  try { currentSource?.stop(); } catch { /* already stopped */ }
  currentSource = null;
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

interface FetchedAudio {
  buffer: AudioBuffer;
  playbackRate: number;
  provider: string;
  /** Fingerprint of the line this audio was synthesized for. */
  fingerprint: string;
}
const audioCache = new Map<string, Promise<FetchedAudio | null>>();
const CACHE_MAX = 60;
/** Cache key includes the full text fingerprint — never utterance id,
 *  so server restarts reusing beat ids cannot return stale audio. */
const CACHE_EPOCH = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : 'dev';
export const audioCacheKey = (speaker: AgentId, text: string, mikeAge: number, mood = '') =>
  `${CACHE_EPOCH}:${lineFingerprint(speaker, text, mikeAge, mood)}`;
/** Flush all prefetched audio (e.g. on build change / voice toggle). */
export function flushAudioCache(): void { audioCache.clear(); }

function decode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  const audioCtx = ensureContext();
  // Promise form; callback fallback for older Safari.
  return audioCtx.decodeAudioData(bytes).catch(
    () => new Promise<AudioBuffer>((resolve, reject) => {
      audioCtx.decodeAudioData(bytes.slice(0), resolve, reject);
    }),
  );
}

/** Fetch + decode one line's audio (cached). Null = use fallback voice. */
export function fetchLineAudio(
  speaker: AgentId,
  text: string,
  mikeAge = 2,
  mood = '',
): Promise<FetchedAudio | null> {
  const key = audioCacheKey(speaker, text, mikeAge, mood);
  const existing = audioCache.get(key);
  if (existing) return existing;
  const work = (async (): Promise<FetchedAudio | null> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      // cache:'no-store' is load-bearing: /api/tts is same-URL for
      // every line (text rides in the POST body), so any HTTP cache
      // keyed by URL would replay the first line's audio under new
      // captions. The server also sends no-store + x-tts-line-hash;
      // verify the fingerprint and retry once cache-busted on mismatch.
      let res = await fetch('/api/tts', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ speaker, text, mikeAge, mood }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (res.ok && res.headers.get('x-tts-line-hash')
          && res.headers.get('x-tts-line-hash') !== key.split(':').pop()) {
        res = await fetch(`/api/tts?h=${key}&r=${Date.now()}`, {
          method: 'POST',
          cache: 'no-store',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ speaker, text, mikeAge, mood }),
        });
        if (res.ok && res.headers.get('x-tts-line-hash')
            && res.headers.get('x-tts-line-hash') !== key.split(':').pop()) return null;
      }
      if (!res.ok) return null;
      const playbackRate = Number(res.headers.get('x-tts-playback-rate') ?? 1) || 1;
      const provider = res.headers.get('x-tts-provider') ?? 'server';
      const bytes = await res.arrayBuffer();
      if (bytes.byteLength < 500) return null;
      const buffer = await decode(bytes);
      return { buffer, playbackRate, provider, fingerprint: key };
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
  for (const line of lines.slice(0, 4)) {
    if (line.speaker === 'viv' || line.speaker === 'bob' || line.speaker === 'mike') {
      void fetchLineAudio(line.speaker, line.original, mikeAge);
    }
  }
}

function speakFallback(
  speaker: AgentId, text: string, mikeAge: number, mood: string,
  hooks: SpeakHooks = {},
  generation = speakGeneration,
): number {
  if (!('speechSynthesis' in window)) return 0;
  const plan = voicePlan(speaker, text, mikeAge, mood);
  const utter = new SpeechSynthesisUtterance(plan.spokenText);
  utter.lang = plan.synthLang;
  utter.pitch = plan.synthPitch;
  utter.rate = plan.synthRate;
  utter.volume = 1;
  const voices = speechSynthesis.getVoices();
  utter.voice =
    voices.find((v) => v.lang.toLowerCase() === plan.synthLang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(plan.synthLang.slice(0, 2))) ??
    voices.find((v) => /hi|hindi/i.test(`${v.lang} ${v.name}`)) ??
    voices.find((v) => v.lang.startsWith('en')) ??
    null;
  const seconds = Math.max(1.5, plan.spokenText.split(/\s+/).length / 2.2);
  let started = false;
  let ended = false;
  const fireStart = () => { if (!started) { started = true; hooks.onStart?.(seconds); } };
  const fireEnd = () => { if (!ended) { ended = true; hooks.onEnd?.(); } };
  utter.onstart = fireStart;
  utter.onend = fireEnd;
  utter.onerror = fireEnd;
  speechSynthesis.cancel();
  speechSynthesis.resume();
  // Chrome/macOS: speak() in the same tick as cancel() can queue the
  // utterance behind the cancelled one or drop/replay it. Yield a
  // tick and re-check generation so a superseded line never speaks.
  setTimeout(() => {
    if (!enabled || generation !== speakGeneration) { fireEnd(); return; }
    speechSynthesis.speak(utter);
  }, 60);
  // Some Android builds never fire onstart; don't leave bubble hidden.
  setTimeout(fireStart, 700);
  return seconds;
}

/**
 * Speak one line. Resolves when playback STARTS, with the audio
 * duration in seconds (actual decoded duration for server audio), so
 * the caller holds the bubble from now for exactly that long.
 * A newer speak()/stopSpeaking() supersedes a still-fetching line:
 * the stale one resolves 0 and never plays over the current line.
 */
export interface SpeakHooks {
  /** Fired exactly when audio starts; bubble/caption appear then. */
  onStart?: (durationSeconds: number) => void;
  /** Fired when audio actually ends; next line may follow. */
  onEnd?: () => void;
}

export async function speak(
  speaker: AgentId,
  text: string,
  mikeAge = 2,
  mood = '',
  hooks: SpeakHooks = {},
): Promise<number> {
  if (!enabled) return 0;
  const generation = ++speakGeneration;
  try { currentSource?.stop(); } catch { /* already stopped */ }
  currentSource = null;
  if ('speechSynthesis' in window) speechSynthesis.cancel();

  const fetched = await fetchLineAudio(speaker, text, mikeAge, mood);
  if (!enabled || generation !== speakGeneration) return 0;
  if (!fetched || fetched.fingerprint !== audioCacheKey(speaker, text, mikeAge, mood)) {
    // Never play audio synthesized for a different line.
    return speakFallback(speaker, text, mikeAge, mood, hooks, generation);
  }

  // Re-resume right before starting: contexts get interrupted by
  // calls/locks/tab switches between turns.
  const running = await resumeAudio();
  if (!enabled || generation !== speakGeneration) return 0;
  if (!running) {
    // WebAudio blocked: try the device voice rather than silence.
    return speakFallback(speaker, text, mikeAge, mood, hooks, generation);
  }
  const audioCtx = ensureContext();
  const source = audioCtx.createBufferSource();
  source.buffer = fetched.buffer;
  source.playbackRate.value = fetched.playbackRate;
  source.connect(master!);
  currentSource = source;
  const seconds = fetched.buffer.duration / fetched.playbackRate;
  source.onended = () => {
    if (currentSource === source) currentSource = null;
    hooks.onEnd?.();
  };
  source.start();
  hooks.onStart?.(seconds);
  return seconds;
}
