import { linePlaybackSeconds } from '../engine/playback.js';
import type { AgentId, FamilyState, Utterance } from '../engine/types.js';
import { Dollhouse } from './scene.js';
import { getVoicesStream, prefetchVoices, speak, toggleVoices, voicesEnabled } from './voices.js';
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
const livingBadge = document.createElement('div');
livingBadge.id = 'living-badge';
livingBadge.textContent = '● living…';
stage.append(speechBubble, thoughtBubble, livingBadge);

function placeBubble(el: HTMLDivElement, id: AgentId, liftPx: number): void {
  const pos = house.screenPosition(id);
  const w = stage.clientWidth;
  const x = Math.min(Math.max(pos.x * w, 86), Math.max(86, w - 86));
  el.style.left = `${x}px`;
  el.style.top = `${pos.y * stage.clientHeight - liftPx}px`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ---- Living playback queue --------------------------------------------------
// Continuous turn-taking: the server prefetches each agent's next fresh
// line while the current one plays. We poll frequently, append only
// utterances we have never seen, and play each new line exactly once
// (bubble + caption + voice), back-to-back with a natural short pause.
// While one speaks, the other two visibly listen (scene orientation) and
// the next speaker's listening thought shows in the thought bubble.
// Old lines are never replayed.
const seen = new Set<string>();
const queue: Utterance[] = [];
let currentLine: Utterance | null = null;
let lineUntil = 0;
let gapUntil = 0;
let thoughtIndex = 0;
let thoughtUntil = 0;
let firstRender = true;

const lineKey = (u: Utterance) => u.id ?? `${u.speaker}|${u.hour}|${u.room}|${u.original}`;

function allLines(s: FamilyState): Utterance[] {
  const out: Utterance[] = [];
  const keys = new Set<string>();
  for (const u of [...(s.days[s.days.length - 1]?.utterances ?? []), ...s.today]) {
    const k = lineKey(u);
    if (keys.has(k)) continue;
    keys.add(k);
    out.push(u);
  }
  return out;
}

function ingest(s: FamilyState): void {
  const lines = allLines(s);
  if (firstRender) {
    // On load, play only the freshest beat (or last few lines) once —
    // not the whole history.
    const fresh = lines.filter((u) => u.beat !== undefined && u.beat === s.beatCount);
    const toPlay = fresh.length ? fresh.slice(-1) : lines.slice(-1);
    const playKeys = new Set(toPlay.map(lineKey));
    for (const u of lines) {
      seen.add(lineKey(u));
      if (playKeys.has(lineKey(u))) queue.push(u);
    }
    firstRender = false;
    return;
  }
  for (const u of lines) {
    const k = lineKey(u);
    if (seen.has(k)) continue;
    seen.add(k);
    queue.push(u);
  }
  // If a tab was asleep for a long while, skip ahead instead of marathoning.
  if (queue.length > 18) queue.splice(0, queue.length - 18);
}

function showLine(u: Utterance): void {
  currentLine = u;
  const speaker = u.speaker === 'world' ? null : u.speaker;
  const listeners = speaker ? AGENTS.filter((a) => a !== speaker) : [];
  house.setSpeaking(speaker, listeners);
  // The next speaker's listening thought, reflecting on what they hear.
  if (speaker) {
    const next = AGENTS[(AGENTS.indexOf(speaker) + 1) % AGENTS.length];
    thoughtIndex = AGENTS.indexOf(next);
    thoughtUntil = performance.now() + 60_000; // held while this line plays
    const a = state.agents[next];
    thoughtBubble.innerHTML = `💭 <b>${escapeHtml(a.name)}</b> ${escapeHtml(a.thought)}`;
    thoughtBubble.hidden = false;
  }
  if (speaker) {
    speechBubble.innerHTML = `<b>${escapeHtml(state.agents[speaker].name)}</b> ${escapeHtml(u.original)}` +
      (u.translation && u.translation !== u.original ? `<small>${escapeHtml(u.translation)}</small>` : '');
    speechBubble.hidden = false;
  } else {
    speechBubble.hidden = true;
  }
  $('caption').textContent =
    `${u.original}${u.translation && u.translation !== u.original ? ` — ${u.translation}` : ''}`;
  document.querySelectorAll('#feed .line').forEach((el) => {
    el.classList.toggle('active', (el as HTMLElement).dataset.key === lineKey(u));
  });
  lineUntil = performance.now() + linePlaybackSeconds(u) * 1000;
  if (speaker && voicesEnabled()) {
    // Server neural audio; hold the bubble for the ACTUAL audio duration.
    const shownAt = performance.now();
    void speak(speaker, u.original, state.agents.mike.ageYears, state.agents[speaker].mood)
      .then((seconds) => {
        if (seconds > 0 && currentLine === u) {
          lineUntil = Math.max(lineUntil, shownAt + seconds * 1000 + 350);
        }
      });
    // Prefetch the next lines' audio while this one plays.
    prefetchVoices(queue, state.agents.mike.ageYears);
  }
}

function playbackTick(now: number): void {
  if (!state) return;
  // Thought bubble: always visible, rotating through each agent's mind.
  if (now >= thoughtUntil) {
    thoughtIndex = (thoughtIndex + 1) % AGENTS.length;
    thoughtUntil = now + 4500;
    const a = state.agents[AGENTS[thoughtIndex]];
    thoughtBubble.innerHTML = `💭 <b>${escapeHtml(a.name)}</b> ${escapeHtml(a.thought)}`;
    thoughtBubble.hidden = false;
  }
  const thinker = AGENTS[thoughtIndex];
  placeBubble(thoughtBubble, thinker, currentLine?.speaker === thinker ? 118 : 64);

  if (now >= lineUntil && now >= gapUntil) {
    const next = queue.shift();
    if (next) {
      showLine(next);
    } else if (currentLine) {
      gapUntil = now + 900; // natural pause between turns
      // Caught up: no replay. Idle movement + thoughts until the next beat.
      currentLine = null;
      speechBubble.hidden = true;
      house.setSpeaking(null);
      $('caption').textContent = '';
    }
  }
  if (currentLine && currentLine.speaker !== 'world') {
    placeBubble(speechBubble, currentLine.speaker, 64);
  }
  livingBadge.textContent = state.paused
    ? '⏸ paused'
    : queue.length || currentLine
      ? `● living · beat ${state.beatCount ?? 0}`
      : '● living… next moment soon';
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
  ingest(state);
  const mike = state.agents.mike;
  $('clock').textContent =
    `Day ${state.day} · ${String(state.hour).padStart(2, '0')}:${String(Math.floor(state.minute ?? 0)).padStart(2, '0')} · ${state.weather} · ` +
    `Mike is ${mike.ageYears.toFixed(2)} years old · warmth ${Math.round(state.warmth)} · tension ${Math.round(state.tension)}` +
    (state.lastTopic ? ` · ${state.lastTopic}` : '');
  $('thoughts').innerHTML = Object.values(state.agents).map((a) => `
    <div class="thought"><b>${escapeHtml(a.name)}</b> <small>${escapeHtml(a.role)} · ${escapeHtml(a.mood)} · ${a.room}</small><br/>
    💭 ${escapeHtml(a.thought)}<br/><small>Plan: ${escapeHtml(a.plan)}</small></div>`).join('');
  $('feed').innerHTML = allLines(state).slice(-12).map((u) => `
    <div class="line${currentLine && lineKey(u) === lineKey(currentLine) ? ' active' : ''}" data-key="${escapeHtml(lineKey(u))}"><b>${escapeHtml(u.speaker)}</b> ${escapeHtml(u.original)}
    <div class="tr">${escapeHtml(u.translation)} <small>(${escapeHtml(u.language)})</small></div></div>`).join('');
  const e = state.economy;
  $('economy').innerHTML = `
    Balance <b>${inr(e.balance)}</b><br/>House fund ${inr(e.savedForHouse)} / ${inr(e.savingsGoal)}
    <div class="bar"><i style="width:${Math.min(100, (e.savedForHouse / e.savingsGoal) * 100)}%"></i></div>
    <small>Salaries ${inr(e.monthly.vivSalary + e.monthly.bobSalary)}/mo · rent ${inr(e.monthly.rent)} · groceries ${inr(e.monthly.groceries)}</small>`;
  $('goals').innerHTML = state.goals.map((g) =>
    `${escapeHtml(g.title)} — ${Math.round(g.progress)}%<div class="bar"><i style="width:${g.progress}%"></i></div>`).join('');
  $('dictionary').innerHTML = state.lexicon.map((l) =>
    `<div><b>${escapeHtml(l.word)}</b> — ${escapeHtml(l.meaning)} <small>(coined by ${escapeHtml(l.coinedBy)}, day ${l.day})</small></div>`).join('');
  $('queued').textContent = state.queuedEvents.length
    ? `Queued for the next beat: ${state.queuedEvents.join(' · ')}` : '';
  const pauseBtn = $('pause');
  if (pauseBtn) pauseBtn.textContent = state.paused ? '▶ Resume' : '⏸ Pause';
}

async function refresh(): Promise<void> {
  try {
    state = await api<FamilyState>('/api/home');
    render();
  } catch {
    // Backend waking up (free tier) — keep the scene idling, retry on poll.
    livingBadge.textContent = '● waking the house…';
  }
}

$('advance-hour').onclick = async () => { state = await api('/api/advance', { hours: 1 }); render(); };
$('advance-day').onclick = async () => { state = await api('/api/advance', { day: true }); render(); };
const pauseBtn = $('pause');
if (pauseBtn) {
  pauseBtn.onclick = async () => {
    await api('/api/settings', { paused: !state?.paused });
    await refresh();
  };
}

// Voices need a user gesture (browser autoplay policy) — make it obvious.
const voicesBtn = $('voices');
voicesBtn.textContent = '🔊 Tap for voices';
voicesBtn.classList.add('tap-voices');
voicesBtn.onclick = () => {
  const on = toggleVoices();
  voicesBtn.textContent = on ? '🔇 Mute voices' : '🔊 Tap for voices';
  voicesBtn.classList.toggle('tap-voices', !on);
  if (on && currentLine && currentLine.speaker !== 'world' && state) {
    const line = currentLine;
    void speak(line.speaker as 'viv' | 'bob' | 'mike', line.original, state.agents.mike.ageYears)
      .then((seconds) => {
        if (seconds > 0) lineUntil = Math.max(lineUntil, performance.now() + seconds * 1000);
      });
    prefetchVoices(queue, state.agents.mike.ageYears);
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

// Session recording: starts on demand, stops → downloadable WebM.
let recorder: MediaRecorder | null = null;
$('record').onclick = async () => {
  if (recorder) { recorder.stop(); recorder = null; $('record').textContent = '● Record session'; return; }
  const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  const voices = getVoicesStream();
  const stream = voices
    ? new MediaStream([...display.getVideoTracks(), ...voices.getAudioTracks()])
    : display;
  const chunks: Blob[] = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }));
    const a = document.createElement('a');
    a.href = url; a.download = `agentic-family-day-${state.day}.webm`; a.click();
    display.getTracks().forEach((t) => t.stop());
  };
  recorder.start();
  $('record').textContent = '■ Stop & download';
};

void refresh();
// Poll for prefetched turns; only new lines queue, played once each.
setInterval(() => void refresh(), 5_000);
