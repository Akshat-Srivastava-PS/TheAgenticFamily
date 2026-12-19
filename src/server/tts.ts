/**
 * Server-side realistic voices for the family.
 *
 * Why server-side: audio files can be captured for recording / the 24/7
 * stream (browser speechSynthesis cannot), every visitor hears the same
 * voices, and synthesis can be prefetched + cached so turns play
 * back-to-back with no gaps.
 *
 * Provider chain (free tier only, no keys):
 *  1. Microsoft Edge neural voices via `msedge-tts` — en-IN-NeerjaNeural
 *     (Viv, and Mike pitch-lifted) / en-IN-PrabhatNeural (Bob): true
 *     neural Indian-English voices, free, no key. Caveat: this is
 *     Edge's undocumented Read
 *     Aloud endpoint — free and keyless, but Microsoft makes no SLA;
 *     if it changes or rate-limits, the chain below keeps voices going.
 *  2. Piper (self-hosted, offline) when PIPER_BIN + voice models are
 *     configured (see scripts/fetch-piper.sh): en_GB-jenny_dioco-medium
 *     (female) / en_GB-alan-medium (male). No quota ever; plainer
 *     than Edge.
 *  3. HTTP 503 -> client falls back to improved speechSynthesis.
 *
 *
 * Env: TTS_PROVIDER=edge|piper|off (default edge, piper auto-fallback),
 * PIPER_BIN, PIPER_VOICE_FEMALE, PIPER_VOICE_MALE (paths to .onnx).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { voicePlan, type VoicePlan } from '../engine/tts-text.js';
import type { AgentId } from '../engine/types.js';

export interface SynthesizedAudio {
  audio: Buffer;
  contentType: string;
  provider: string;
  /** Client playback-rate pitch lift (Mike via Piper). */
  playbackRate: number;
}

interface CacheEntry extends SynthesizedAudio { at: number }
const cache = new Map<string, CacheEntry>();
/** Cache epoch = process start; every restart/deploy flushes the LRU
 *  (in-memory anyway) and keys are epoch-stamped so nothing stale
 *  can be served across deploys. */
export const TTS_CACHE_EPOCH = new Date().toISOString();
const CACHE_MAX = 240;
const inflight = new Map<string, Promise<SynthesizedAudio>>();

export const ttsStats = {
  provider: process.env.TTS_PROVIDER ?? 'edge',
  synthesized: 0,
  cacheHits: 0,
  fallbacks: 0,
  lastProvider: null as string | null,
  lastError: null as string | null,
  lastLatencyMs: null as number | null,
};

function piperConfigured(): boolean {
  return Boolean(
    process.env.PIPER_BIN && existsSync(process.env.PIPER_BIN) &&
    process.env.PIPER_VOICE_FEMALE && existsSync(process.env.PIPER_VOICE_FEMALE) &&
    process.env.PIPER_VOICE_MALE && existsSync(process.env.PIPER_VOICE_MALE),
  );
}

async function synthesizeEdge(plan: VoicePlan): Promise<SynthesizedAudio> {
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 8_000,
    synthesisTimeoutMs: 20_000,
  });
  await tts.setMetadata(
    plan.edgeVoice,
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
  );
  const { audioStream } = tts.toStream(plan.spokenText, {
    pitch: `${plan.pitchHz >= 0 ? '+' : ''}${plan.pitchHz}Hz`,
    rate: `${plan.ratePct >= 0 ? '+' : ''}${plan.ratePct}%`,
  });
  const chunks: Buffer[] = [];
  for await (const chunk of audioStream) chunks.push(chunk as Buffer);
  const audio = Buffer.concat(chunks);
  if (audio.length < 500) throw new Error('edge tts returned no audio');
  return {
    audio, contentType: 'audio/mpeg',
    provider: `edge:${plan.edgeVoice}`, playbackRate: 1,
  };
}

function synthesizePiper(plan: VoicePlan): Promise<SynthesizedAudio> {
  const model = plan.piperVoice === 'female'
    ? process.env.PIPER_VOICE_FEMALE!
    : process.env.PIPER_VOICE_MALE!;
  return new Promise((resolve, reject) => {
    const proc = spawn(process.env.PIPER_BIN!, [
      '--model', model,
      '--length-scale', String(plan.lengthScale),
      '--sentence-silence', '0.15',
      '--output-raw',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('piper timeout')); }, 20_000);
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
    proc.on('error', (err) => { clearTimeout(timer); reject(err); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      const pcm = Buffer.concat(chunks);
      if (code !== 0 || pcm.length < 1000) {
        reject(new Error(`piper failed (${code}): ${stderr.slice(0, 200)}`));
        return;
      }
      // Piper medium voices: 22050 Hz 16-bit mono PCM -> WAV container.
      resolve({
        audio: wavWrap(pcm, 22050), contentType: 'audio/wav',
        provider: `piper:${plan.piperVoice}`, playbackRate: plan.playbackRate,
      });
    });
    proc.stdin.end(plan.spokenText + '\n');
  });
}

export function wavWrap(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const cacheKey = (speaker: AgentId, text: string, mikeAge: number, mood: string) =>
  createHash('sha256')
    .update(`${speaker}|${text}|${Math.round(mikeAge * 2) / 2}|${mood}`)
    .digest('hex');

/**
 * Synthesize one line, cached + deduped in-flight. Throws only when
 * every configured provider fails (client then uses speechSynthesis).
 */
export async function synthesizeLine(
  speaker: AgentId,
  text: string,
  mikeAgeYears = 2,
  mood = '',
): Promise<SynthesizedAudio> {
  const mode = (process.env.TTS_PROVIDER ?? 'edge').toLowerCase();
  if (mode === 'off') throw new Error('tts disabled (TTS_PROVIDER=off)');
  const key = `${TTS_CACHE_EPOCH}:${cacheKey(speaker, text, mikeAgeYears, mood)}`;
  const hit = cache.get(key);
  if (hit) {
    ttsStats.cacheHits += 1;
    return hit;
  }
  const pending = inflight.get(key);
  if (pending) return pending;

  const plan = voicePlan(speaker, text, mikeAgeYears, mood);
  const startedAt = Date.now();
  const work = (async (): Promise<SynthesizedAudio> => {
    const errors: string[] = [];
    const order = mode === 'piper' ? ['piper', 'edge'] : ['edge', 'piper'];
    for (const provider of order) {
      try {
        if (provider === 'piper' && !piperConfigured()) continue;
        const result = provider === 'edge'
          ? await synthesizeEdge(plan)
          : await synthesizePiper(plan);
        if (errors.length) ttsStats.fallbacks += 1;
        ttsStats.synthesized += 1;
        ttsStats.lastProvider = result.provider;
        ttsStats.lastLatencyMs = Date.now() - startedAt;
        ttsStats.lastError = errors.length ? errors.join('; ') : null;
        cache.set(key, { ...result, at: Date.now() });
        if (cache.size > CACHE_MAX) {
          const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (oldest) cache.delete(oldest[0]);
        }
        return result;
      } catch (err) {
        errors.push(`${provider}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    ttsStats.lastError = errors.join('; ') || 'no tts provider configured';
    throw new Error(ttsStats.lastError);
  })();
  inflight.set(key, work);
  try {
    return await work;
  } finally {
    inflight.delete(key);
  }
}

/** Warm the cache for a fresh turn line so playback never waits. */
export function prefetchLine(
  speaker: AgentId,
  text: string,
  mikeAgeYears = 2,
  mood = '',
): void {
  void synthesizeLine(speaker, text, mikeAgeYears, mood).catch(() => {
    // Fallback handled client-side; prefetch failure is not fatal.
  });
}

export function ttsHealth() {
  return {
    mode: process.env.TTS_PROVIDER ?? 'edge',
    piperConfigured: piperConfigured(),
    cacheSize: cache.size,
    cacheEpoch: TTS_CACHE_EPOCH,
    synthesized: ttsStats.synthesized,
    cacheHits: ttsStats.cacheHits,
    fallbacks: ttsStats.fallbacks,
    lastProvider: ttsStats.lastProvider,
    lastLatencyMs: ttsStats.lastLatencyMs,
    lastError: ttsStats.lastError,
  };
}
