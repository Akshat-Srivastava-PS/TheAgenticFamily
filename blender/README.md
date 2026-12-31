# The Agentic Family — Blender Mini-Series

Agent-directed 3D animated shorts: Viv, Bob, and Mike (AI agents with minds,
memories, goals, and a ₹ household economy) live their life; their
interaction generates the dialogue; Blender renders it. See `plan.md` for
the full concept, art direction, interactive-publishing phases (live website
with free-text subscriber god-mode events first, Twitch/YouTube Live second),
and monetization design ($10/month to interact, watching free).

## Run episode 1
Blender 4.2 LTS portable lives in `blender-dist/` (not in git). On a fresh
machine, install Blender 4.x and set `BLENDER=/path/to/blender`.

```bash
cd ~/workspace/blender-mini-series
./render_episode.sh episodes/ep01.json ep01
```

Output: `output/ep01.mp4` (1280×720 upscale of the 960×540 render, 10 fps,
title card + captions with inner thoughts + end card + real voices over a
quiet music bed), stills in `stills/`.

Preview one frame without rendering everything:

```bash
PREVIEW_FRAME=117 RENDER_SAMPLES=4 ./blender-dist/blender -b --python build_episode.py -- episodes/ep01.json output/preview
```

## How it works
- `episodes/*.json` — episode script: beats with speaker, line, thought,
  duration, positions, actions (`wave`, `bounce`, `point_up`, `shrug`,
  `gesture`, `lean_in`, `idle`), camera shot (`wide`, `medium_bob`,
  `medium_viv_mike`, `close_mike`, `close_viv`, `close_bob`), mood
  (`morning`/`evening`), fps, resolution.
- `build_episode.py` — Blender Python: procedural living-room set and
  stylized characters (no external assets), eased keyframe animation,
  warm lighting with soft shadows, headless Eevee render. Renders in
  parallel chunks via `FRAME_START`/`FRAME_END`.
- `caption_pass.py` — PIL title card, caption bars (line + italic thought,
  speaker color), end card.
- `make_voices.py` — real voices: Edge neural TTS, Viv = en-IN-NeerjaNeural,
  Bob = en-IN-PrabhatNeural, Mike = Neerja pitch-lifted +48Hz (same casting
  as the live family). Per-beat synthesis synced to beat windows, mixed over
  the quiet bed. Free, no key; needs `pip install edge-tts`.
- `make_audio.py` — procedural music-box tone bed (now the quiet under-bed).
- `render_episode.sh` — end-to-end driver + ffmpeg assembly + stills.

## Write episode 2
1. Copy `episodes/ep01.json` to `episodes/ep02.json`.
2. Beats should come from the agent loop (the family simulation) via the
   director step in `plan.md` — dialogue emerges from Viv/Bob/Mike
   responding to each other; do not puppet fixed lines when the loop is up.
3. Keep 6–9 beats, 30–60 seconds total, pure English, one small arc:
   problem → friction → affection → warm button.
4. Render: `./render_episode.sh episodes/ep02.json ep02`

## Next steps (Akshat's calls)
- Voices: done Dec 30, 2026 — `make_voices.py` (Neerja/Prabhat casting).
- Phase 1 website: god-mode intake preview live on `public/watch.html`
  (moderation/rate-limit/queue gate ported from
  `openclaw/scripts/godmode_intake.py`, runs locally in the browser while
  the backend is suspended; $10/month gate designed, nothing charged).
  Server-side intake + payments wire up when the live home returns.
- Phase 2: Twitch/YouTube Live chat events through the same queue.
- YouTube upload of episodes: only on Akshat's explicit word. Nothing in
  this folder uploads or posts anything.

## Realism / Cycles
`RENDER_ENGINE=cycles RENDER_SAMPLES=128` renders path-traced with
adaptive sampling + OpenImageDenoise + clamped light paths. Measured on
this VM: 244 s/frame at 1280x720 (no GPU) vs ~9 s Eevee at 960x540, so
episode 1 ships Eevee with the realism stack (AgX, procedural PBR detail,
skin SSS, window area light, depth of field) plus a Cycles hero still in
`stills/`. See plan.md for the realism ceiling and free-asset upgrade path.
