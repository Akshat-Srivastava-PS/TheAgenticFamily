import type { AgentId, FamilyState, Utterance } from '../engine/types.js';
import { Dollhouse } from './scene.js';
import { speak, toggleVoices, voicesEnabled } from './voices.js';
import './styles.css';

const $ = (id: string) => document.getElementById(id)!;
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const house = new Dollhouse($('scene') as HTMLCanvasElement);
const AGENTS: AgentId[] = ['viv', 'bob', 'mike'];
let state: FamilyState;

// ---- In-scene bubbles (DOM overlay projected from 3D head positions) ----
const stage = $('stage');
const speechBubble = document.createElement('div');
speechBubble.id = 'speech-bubble';
speechBubble.hidden = true;
const thoughtBubble = document.createElement('div');
thoughtBubble.id = 'thought-bubble';
thoughtBubble.hidden = true;
stage.append(speechBubble, thoughtBubble);

function placeBubble(el: HTMLDivElement, id: AgentId, liftPx: number): void {
  const pos = house.screenPosition(id);
  const w = stage.clientWidth;
  const x = Math.min(Math.max(pos.x * w, 86), Math.max(86, w - 86));
  el.style.left = `${x}px`;
  el.style.top = `${pos.y * stage.clientHeight - liftPx}px`;
}

// ---- Conversation playback: presentation of current state, looping ----
let lines: Utterance[] = [];
let lineIndex = -1;
let lineUntil = 0;
let currentLine: Utterance | null = null;
let thoughtIndex = 0;
let thoughtUntil = 0;

function playbackLines(s: FamilyState): Utterance[] {
  if (s.today.length) return s.today;
  return s.days[s.days.length - 1]?.utterances ?? [];
}

function showLine(u: Utterance): void {
  currentLine = u;
  const speaker = u.speaker === 'world' ? null : u.speaker;
  const listener = speaker ? AGENTS.find((a) => a !== speaker && state.agents[a].room === state.agents[speaker].room) ?? null : null;
  house.setSpeaking(speaker, listener);
  if (speaker) {
    speechBubble.innerHTML = `<b>${state.agents[speaker].name}</b> ${escapeHtml(u.original)}` +
      (u.translation && u.translation !== u.original ? `<small>${escapeHtml(u.translation)}</small>` : '');
    speechBubble.hidden = false;
  } else {
    speechBubble.hidden = true;
  }
  $('caption').textContent = `${u.original}${u.translation && u.translation !== u.original ? ` — ${u.translation}` : ''}`;
  document.querySelectorAll('#feed .line').forEach((el) => {
    el.classList.toggle('active', !!u.original && (el.textContent ?? '').includes(u.original));
  });
  if (speaker && voicesEnabled()) speak(speaker, u.original, state.agents.mike.ageYears);
  const words = u.original.split(/\s+/).length;
  lineUntil = performance.now() + Math.min(7000, Math.max(3000, 1600 + words * 420));
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

function playbackTick(now: number): void {
  if (!state) return;
  // Thought bubble: always visible, rotating through each agent's mind.
  if (now >= thoughtUntil) {
    thoughtIndex = (thoughtIndex + 1) % AGENTS.length;
    thoughtUntil = now + 4500;
    const a = state.agents[AGENTS[thoughtIndex]];
    thoughtBubble.innerHTML = `💭 <b>${a.name}</b> ${escapeHtml(a.thought)}`;
    thoughtBubble.hidden = false;
  }
  const thinker = AGENTS[thoughtIndex];
  placeBubble(thoughtBubble, thinker, currentLine?.speaker === thinker ? 118 : 64);

  if (!lines.length) { speechBubble.hidden = true; house.setSpeaking(null); return; }
  if (now >= lineUntil) {
    lineIndex += 1;
    if (lineIndex >= lines.length) {
      // Interlude: thoughts only for a few seconds, then replay the scene.
      lineIndex = -1;
      currentLine = null;
      speechBubble.hidden = true;
      house.setSpeaking(null);
      $('caption').textContent = '';
      lineUntil = now + 6000;
      return;
    }
    showLine(lines[lineIndex]);
  }
  if (currentLine && currentLine.speaker !== 'world') {
    placeBubble(speechBubble, currentLine.speaker, 64);
  }
}

function bubbleLoop(now: number): void {
  playbackTick(now);
  requestAnimationFrame(bubbleLoop);
}
requestAnimationFrame(bubbleLoop);

async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, body ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  } : undefined);
  return res.json() as Promise<T>;
}

function render(): void {
  house.update(state);
  const mike = state.agents.mike;
  $('clock').textContent =
    `Day ${state.day} · ${String(state.hour).padStart(2, '0')}:00 · ${state.weather} · ` +
    `Mike is ${mike.ageYears.toFixed(2)} years old · warmth ${Math.round(state.warmth)} · tension ${Math.round(state.tension)}`;
  $('thoughts').innerHTML = Object.values(state.agents).map((a) => `
    <div class="thought"><b>${a.name}</b> <small>${a.role} · ${a.mood} · ${a.room}</small><br/>
    💭 ${a.thought}<br/><small>Plan: ${a.plan}</small></div>`).join('');
  const all = [...(state.days[state.days.length - 1]?.utterances ?? []), ...state.today];
  $('feed').innerHTML = all.slice(-9).map((u) => `
    <div class="line"><b>${u.speaker}</b> ${u.original}
    <div class="tr">${u.translation} <small>(${u.language})</small></div></div>`).join('');
  const e = state.economy;
  $('economy').innerHTML = `
    Balance <b>${inr(e.balance)}</b><br/>House fund ${inr(e.savedForHouse)} / ${inr(e.savingsGoal)}
    <div class="bar"><i style="width:${Math.min(100, (e.savedForHouse / e.savingsGoal) * 100)}%"></i></div>
    <small>Salaries ${inr(e.monthly.vivSalary + e.monthly.bobSalary)}/mo · rent ${inr(e.monthly.rent)} · groceries ${inr(e.monthly.groceries)}</small>`;
  $('goals').innerHTML = state.goals.map((g) =>
    `${g.title} — ${Math.round(g.progress)}%<div class="bar"><i style="width:${g.progress}%"></i></div>`).join('');
  $('dictionary').innerHTML = state.lexicon.map((l) =>
    `<div><b>${l.word}</b> — ${l.meaning} <small>(coined by ${l.coinedBy}, day ${l.day})</small></div>`).join('');
  $('queued').textContent = state.queuedEvents.length
    ? `Queued: ${state.queuedEvents.join(' · ')}` : '';

  // Restart playback only when the conversation actually changed
  // (advance / new day), not on every 30s refresh.
  const next = playbackLines(state);
  const key = (ls: Utterance[]) => ls.map((u) => `${u.speaker}:${u.original}`).join('|');
  if (key(next) !== key(lines)) {
    lines = next;
    lineIndex = -1;
    lineUntil = 0;
    thoughtUntil = 0;
  }
}

async function refresh(): Promise<void> {
  state = await api<FamilyState>('/api/home');
  render();
}

$('advance-hour').onclick = async () => { state = await api('/api/advance', { hours: 1 }); render(); };
$('advance-day').onclick = async () => { state = await api('/api/advance', { day: true }); render(); };

// Voices need a user gesture (browser autoplay policy) — make it obvious.
const voicesBtn = $('voices');
voicesBtn.textContent = '🔊 Tap for voices';
voicesBtn.classList.add('tap-voices');
voicesBtn.onclick = () => {
  const on = toggleVoices();
  voicesBtn.textContent = on ? '🔇 Mute voices' : '🔊 Tap for voices';
  voicesBtn.classList.toggle('tap-voices', !on);
  if (on && currentLine && currentLine.speaker !== 'world') {
    speak(currentLine.speaker, currentLine.original, state.agents.mike.ageYears);
    lineUntil = Math.max(lineUntil, performance.now() + 3500);
  }
};
$('event-send').onclick = async () => {
  const input = $('event-input') as HTMLInputElement;
  if (!input.value.trim()) return;
  await api('/api/events', { event: input.value.trim() });
  input.value = '';
  await refresh();
};
$('stream').onclick = () => {
  const on = document.body.classList.toggle('stream');
  $('live-badge').hidden = !on;
  $('stage').classList.toggle('portrait', on && innerWidth < innerHeight);
};

// Session recording: starts on demand (or wire to entry), stops → downloadable WebM.
let recorder: MediaRecorder | null = null;
$('record').onclick = async () => {
  if (recorder) { recorder.stop(); recorder = null; $('record').textContent = '● Record session'; return; }
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  const chunks: Blob[] = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
    const a = document.createElement('a');
    a.href = url; a.download = `agentic-family-day-${state.day}.webm`; a.click();
    stream.getTracks().forEach((t) => t.stop());
  };
  recorder.start();
  $('record').textContent = '■ Stop & download';
};

void refresh();
setInterval(() => void refresh(), 30000);
