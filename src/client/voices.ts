import type { AgentId } from '../engine/types.js';

/** Audible voices via browser speechSynthesis; distinct pitch/rate per character.
 *  Mike's pitch lowers as he ages. Hook point: replace speak() with an open
 *  TTS service (e.g. Piper/Kokoro on Hugging Face) for richer voices. */
const PROFILE: Record<AgentId, { pitch: number; rate: number }> = {
  viv: { pitch: 1.15, rate: 0.98 },
  bob: { pitch: 0.82, rate: 1.02 },
  mike: { pitch: 1.9, rate: 0.92 },
};

let enabled = false;
export const voicesEnabled = () => enabled;
export function toggleVoices(): boolean {
  enabled = !enabled;
  if (!enabled) speechSynthesis.cancel();
  return enabled;
}

export function speak(speaker: AgentId, text: string, mikeAge = 2): void {
  if (!enabled || !('speechSynthesis' in window)) return;
  const utter = new SpeechSynthesisUtterance(text);
  const profile = { ...PROFILE[speaker] };
  if (speaker === 'mike') profile.pitch = Math.max(0.9, 1.9 - (mikeAge - 2) * 0.07);
  utter.pitch = profile.pitch;
  utter.rate = profile.rate;
  const voices = speechSynthesis.getVoices();
  utter.voice = voices.find((v) => /hi|hindi/i.test(v.lang)) ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
  speechSynthesis.cancel(); // stay in sync with the bubble on screen
  speechSynthesis.speak(utter);
}
