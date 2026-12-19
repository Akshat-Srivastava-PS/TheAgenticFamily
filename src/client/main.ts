import { linePlaybackSeconds, NATURAL_PAUSE_MS, resyncDropCount } from '../engine/playback.js';
import type { AgentId, FamilyState, Utterance } from '../engine/types.js';
import { Dollhouse } from './scene.js';
import {
  getVoicesStream, onVoiceStatus, prefetchVoices, speak, toggleVoices,
  voicesEnabled, voicesWereOn, type VoiceStatus,
} from './voices.js';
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
const eventBanner = document.createElement('div');
eventBanner.id = 'event-banner';
const voiceStatusEl = document.createElement('div');
voiceStatusEl.id = 'voice-status';
voiceStatusEl.textContent = '🔇 voices off';
stage.append(speechBubble, thoughtBubble, livingBadge, eventBanner, voiceStatusEl);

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
// Synchronized turn unit: bubble appears exactly when audio starts,
// stays for the audio's actual duration, next line only after audio
// ends + natural pause. Text never runs ahead of voice.
let audioState: 'none' | 'loading' | 'playing' | 'ended' = 'none';
let audioLoadingCap = 0; // give up waiting for audio after this
let pauseUntil = 0;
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
  // Resync rule: >6 turns behind = stale queue (asleep tab, slow
  // network). Jump to the newest lines instead of drifting minutes
  // behind the living house playing old speech.
  const drop = resyncDropCount(queue.length);
  if (drop > 0) {
    queue.splice(0, drop);
    livingBadge.textContent = '● resynced to the living moment';
  }
}

function revealLineText(u: Utterance): void {
  const speaker = u.speaker === 'world' ? null : u.speaker;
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
}

/** Start this line's audio; bubble/caption reveal at audio START. */
function startLineAudio(u: Utterance): void {
  if (u.speaker === 'world') return;
  const speaker = u.speaker;
  audioState = 'loading';
  audioLoadingCap = performance.now() + 9_500;
  let revealed = false;
  void speak(speaker, u.original, state.agents.mike.ageYears, state.agents[speaker].mood, {
    onStart: (seconds) => {
      if (currentLine !== u || revealed) return;
      revealed = true;
      audioState = 'playing';
      revealLineText(u); // text and voice begin together
      lineUntil = performance.now() + seconds * 1000;
    },
    onEnd: () => {
      if (currentLine !== u) return;
      audioState = 'ended';
      lineUntil = performance.now();
      pauseUntil = performance.now() + (queue.length > 3 ? 250 : NATURAL_PAUSE_MS);
    },
  }).then((seconds) => {
    if (currentLine !== u) return;
    if (seconds === 0 && !revealed) {
      // Audio unavailable/blocked: show text, keep the turn moving.
      revealed = true;
      audioState = 'none';
      revealLineText(u);
      lineUntil = performance.now() + linePlaybackSeconds(u) * 1000;
    }
  }).catch(() => {
    if (currentLine === u && !revealed) {
      revealed = true;
      audioState = 'none';
      revealLineText(u);
      lineUntil = performance.now() + linePlaybackSeconds(u) * 1000;
    }
  });
  prefetchVoices(queue, state.agents.mike.ageYears);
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
  pauseUntil = 0;
  if (speaker && voicesEnabled()) {
    // Bubble stays hidden until the voice actually starts — no
    // text-ahead-of-voice drift. Listening pose shows meanwhile.
    speechBubble.hidden = true;
    $('caption').textContent = '';
    lineUntil = performance.now() + 60_000; // governed by audio events
    startLineAudio(u);
  } else {
    audioState = 'none';
    revealLineText(u);
    lineUntil = performance.now() + linePlaybackSeconds(u) * 1000;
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

  // Advance only when the synchronized unit completes: audio ended
  // (or text-only estimate elapsed) + natural pause. A loading line
  // whose audio never arrives falls back to text after the cap.
  if (audioState === 'loading' && now > audioLoadingCap && currentLine) {
    audioState = 'none';
    revealLineText(currentLine);
    lineUntil = now + linePlaybackSeconds(currentLine) * 1000;
  }
  const unitComplete = audioState === 'ended' || audioState === 'none';
  if (unitComplete && now >= lineUntil && now >= gapUntil && now >= pauseUntil) {
    const next = queue.shift();
    if (next) {
      showLine(next);
    } else if (currentLine) {
      // Natural pause; shorter when a backlog is waiting to be heard.
      gapUntil = now + (queue.length > 3 ? 250 : 900);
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
  const arcs = state.activeEvents ?? [];
  eventBanner.textContent = arcs.length
    ? arcs.map((e) => `⚡ ${e.description} · ${e.phase}`).join('   ')
    : '';
  $('active-events').innerHTML = arcs.length
    ? arcs.map((e) => `
      <div class="event-arc"><b>${escapeHtml(e.description)}</b>
      <span class="phase">${escapeHtml(e.kind)} · ${escapeHtml(e.phase)}</span>
      <div class="bar"><i style="width:${Math.min(100, (e.turnsElapsed / Math.max(1, e.durationTurns)) * 100)}%"></i></div>
      <small>${escapeHtml(e.effects.join(' · '))} · turn ${e.turnsElapsed}/${e.durationTurns}</small>
      <button data-resolve="${escapeHtml(e.id)}">End event</button></div>`).join('')
    : '<small>No active events. Drop one above — surroundings and conversation will adapt.</small>';
  const ws = state.whisperState;
  $('whisper-state').textContent = ws && ws.turnsLeft > 0
    ? `Whispering to ${state.agents[ws.agent].name}: "${ws.text}" (${ws.turnsLeft} turns left)`
    : '';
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

// Voices need a user gesture (browser autoplay policy) — make state
// visible: off / starting / on / blocked-tap-again, never silent failure.
const voicesBtn = $('voices');
function paintVoiceStatus(status: VoiceStatus): void {
  const label: Record<VoiceStatus, string> = {
    off: voicesWereOn() ? '🔊 Tap to resume voices' : '🔊 Tap for voices',
    starting: '🔊 Starting voices…',
    on: '🔇 Mute voices',
    blocked: '🔇 Voices blocked — tap again',
  };
  voicesBtn.textContent = label[status];
  voicesBtn.classList.toggle('tap-voices', status !== 'on');
  voiceStatusEl.textContent = {
    off: '🔇 voices off',
    starting: '🔊 voices starting…',
    on: '🔊 voices on',
    blocked: '⚠️ voices blocked — tap the button',
  }[status];
  voiceStatusEl.classList.toggle('blocked', status === 'blocked');
}
onVoiceStatus(paintVoiceStatus);
voicesBtn.onclick = async () => {
  const on = await toggleVoices();
  if (on && currentLine && currentLine.speaker !== 'world' && state) {
    speechBubble.hidden = true;
    $('caption').textContent = '';
    lineUntil = performance.now() + 60_000;
    startLineAudio(currentLine);
  }
};
$('event-send').onclick = async () => {
  const input = $('event-input') as HTMLInputElement;
  if (!input.value.trim()) return;
  const event = input.value.trim();
  input.value = '';
  // Immediate visible feedback, then the server state confirms it.
  eventBanner.textContent = `⚡ ${event} · arrival`;
  await api('/api/events', { event });
  await refresh();
};
$('active-events').addEventListener('click', async (ev) => {
  const btn = (ev.target as HTMLElement).closest('[data-resolve]') as HTMLElement | null;
  if (!btn?.dataset.resolve) return;
  await api('/api/events/resolve', { id: btn.dataset.resolve });
  await refresh();
});
$('whisper-send').onclick = async () => {
  const input = $('whisper-input') as HTMLInputElement;
  const agent = ($('whisper-agent') as HTMLSelectElement).value;
  if (!input.value.trim()) return;
  await api('/api/whisper', { whisper: input.value.trim(), agent });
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
