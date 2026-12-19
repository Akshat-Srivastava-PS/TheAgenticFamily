import type { FamilyState } from '../engine/types.js';
import { Dollhouse } from './scene.js';
import { speak, toggleVoices, voicesEnabled } from './voices.js';
import './styles.css';

const $ = (id: string) => document.getElementById(id)!;
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const house = new Dollhouse($('scene') as HTMLCanvasElement);
let state: FamilyState;
let spokenCount = 0;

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
  const lines = [...(state.days[state.days.length - 1]?.utterances ?? []), ...state.today];
  $('feed').innerHTML = lines.slice(-9).map((u) => `
    <div class="line"><b>${u.speaker}</b> ${u.original}
    <div class="tr">${u.translation} <small>(${u.language})</small></div></div>`).join('');
  const last = lines[lines.length - 1];
  $('caption').textContent = last ? `${last.original} — ${last.translation}` : '';
  if (voicesEnabled() && lines.length > spokenCount) {
    for (const u of lines.slice(spokenCount)) {
      if (u.speaker !== 'world') speak(u.speaker, u.original, mike.ageYears);
    }
  }
  spokenCount = lines.length;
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
}

async function refresh(): Promise<void> {
  state = await api<FamilyState>('/api/home');
  render();
}

$('advance-hour').onclick = async () => { state = await api('/api/advance', { hours: 1 }); render(); };
$('advance-day').onclick = async () => { state = await api('/api/advance', { day: true }); render(); };
$('voices').onclick = () => { $('voices').textContent = toggleVoices() ? '🔇 Voices' : '🔊 Voices'; };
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
