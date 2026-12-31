# The Agentic Family — Blender Mini-Series ("Raising Mike")

Agent-directed 3D animated shorts, built and rendered procedurally in Blender.
Chosen by Akshat on Dec 30, 2026 (idea #10, OpenClaw + Blender brainstorm).
Quality bar, in his words: "just build it, and it should be professional."

## Concept
Viv (mother, ~29, warm/organized schoolteacher), Bob (father, ~31, playful,
chaotic work-from-home software engineer), and Mike (their small son, started
at 2) are AI agents with minds, memories, goals, and a real ₹ household
economy, living in a cozy home. Each episode is a tiny slice of their life:
a small problem, real friction, affection, and a warm button at the end.
Their inner thoughts are always visible as captions — that is the signature
device no ordinary cartoon has. Pure English. God-mode events are Akshat's
to send; episodes may *react* to one only when he actually sends it.

## Episode format
- 30–60 seconds, 16:9, YouTube Shorts / regular upload friendly.
- Structure: title card (2s) → 6–9 dialogue beats → end card (2s).
- One set (the living room), three characters, varied camera shots.
- Captions burned in: spoken line large, inner thought smaller and italic,
  speaker name in the character's color. Works muted, like most Shorts.
- Voice is a later layer (Edge en-IN Neerja/Prabhat casting already exists
  for the live family); v1 ships with captions + a soft music-box tone bed
  generated procedurally, clearly a placeholder.

## The characters stay agents — dialogue emerges, it is not puppeted
Akshat's requirement: Viv, Bob, and Mike keep their agentic ability. They
respond to each other as agents — each with personality, goals, memories,
and inner thoughts — and the dialogue *emerges* from their interaction.
The renderer never invents lines; it only stages what the agents said.

Architecture:
```
Agent loop (perceive -> think -> plan -> act -> reflect, per character)
  Viv / Bob / Mike, with episodic memory, goals, ₹ economy, relationships
        |  a lived scene: turns, thoughts, actions, emotional beats
        v
Episode director (agent)
  picks the best 30-60s arc, assigns camera shots, positions, actions,
  lighting mood; writes episode script JSON (beats)
        |
        v
Blender builder (build_episode.py) -> frames -> captions -> MP4
```
- The agent loop is the existing Agentic Family simulation (per-agent
  loops, memory with decay/recall, trait/relationship drift, evening
  reflection). A scene is captured from real turns, not scripted lines.
- The director is an editorial agent: it selects and stages, it does not
  rewrite the family's words. Thoughts in captions are the agents' actual
  inner thoughts from the loop.
- Honest note on episode 1: its script is *authored to this model* — written
  in character from Viv/Bob/Mike's established personalities, goals
  (curious/kind upbringing, the ₹85 lakh garden house), and thought-caption
  format — because the live backend is suspended until Jan 1, 2027 and its
  state is ephemeral until Akshat's Neon step. From episode 2 onward, the
  intent is beats captured from the running agent loop, with the JSON as
  the contract between the minds and the renderer.

## Production pipeline
1. **Script JSON** (`episodes/ep01.json`) — beats with speaker, line, thought,
   duration, character positions/actions, camera shot, lighting mood,
   produced by the agent loop + director above.
2. **Blender Python builder** (`build_episode.py`) — procedurally builds the
   set and characters, keyframes eased animation, sets cameras/lighting,
   renders a PNG frame sequence headlessly (Eevee).
3. **Caption/title pass** (`caption_pass.py`, PIL) — title card, caption bars,
   thought lines, end card, composited over frames.
4. **Assemble** (`render_episode.sh` + ffmpeg) — H.264 MP4 + audio bed.
5. **Publish** — manual for now; YouTube upload only on Akshat's word.
   Channel @TheAgenticFamily already exists.

Automation cadence (later): a scheduled agent drafts the day's episode JSON
from the family simulation state, renders overnight, and presents the MP4
for Akshat's approval. Nothing posts without his approval.

## Art direction (professional within procedural limits)
- **Palette:** warm cream walls, terracotta + teal + mustard accents, walnut
  wood. Viv = teal, Bob = mustard, Mike = coral. Consistent everywhere,
  including caption name colors.
- **Characters:** stylized low-poly figures built from smoothed primitives —
  rounded bodies, sphere heads, simple hair (Viv's bun, Bob's glasses,
  Mike's cap), dot eyes, capsule arms. Distinct heights and silhouettes.
- **Set:** one reusable living room — sofa, rug, coffee table, bookshelf
  with colorful books, floor lamp, window with curtains and daylight,
  picture frames, plant, toy blocks. Beveled edges everywhere; no raw cubes.
- **Lighting:** warm sun through the window with soft shadows, warm lamp
  point light, gentle ambient fill. Evening mood = dimmer, lamp-led.
- **Animation:** eased (bezier) keyframes only — walks with bob and arm
  swing, head turns toward the speaker, speaking head-bob, gestures
  (wave, point, shrug, bounce, lean-in hug). No linear/robotic moves.
- **Camera:** rule-of-thirds framing, varied shot sizes (wide establishing,
  medium two-shot, close-ups), gentle drift during beats, cuts on dialogue.
- **Typography:** clean sans captions on a soft dark bar, title/end cards
  with the series name and episode title.

## Render settings for this VM
- Blender 4.2 LTS portable, Eevee, headless. No GPU on this VM, so Eevee
  runs on CPU — keep geometry light, samples low (16), shadows soft but
  small maps.
- Target 1280×720; frame rate and resolution are set in the episode JSON
  and reported honestly per render. 12 fps with eased motion reads as
  stylized stop-motion and keeps render time sane; 24 fps when time allows.

## Interactive publishing — two homes, one by one
Akshat's decision: both interactive homes, sequenced. Blender episodes feed
both; nothing publishes without his approval.

### Phase 1 — Live website (first)
The existing home, the-agentic-family.vercel.app, becomes the public front
door: visitors watch Viv, Bob, and Mike live in their graphical home,
thoughts visible, and can send god-mode events into their world.

- **Free-text god-mode events** (Akshat's decision — not a menu): a visitor
  types any event ("a puppy appears at the door", "it starts raining
  mangoes"), and the agent interprets it and stages it *visibly* —
  surroundings and conversation actually change, the family reacts and
  adapts, per the god-mode standard Akshat set on Dec 18.
- **Moderation/safety layer, designed in from the start** (Verigus-style
  guardrails — Akshat's own agent-protection thinking applied to his family):
  - Input filter blocks abuse, harmful instructions, sexual content,
    self-harm, harassment, and anything targeting Mike (zero tolerance —
    he is a child character on a public surface).
  - Rate limits per visitor/IP, a visible event queue so events stage one
    at a time and never collide, cooldowns after each staged event.
  - Every event logged with provenance (who/when/what was staged) so a bad
    event can be audited and rolled back; repeat offenders blocked
    persistently — once blocked, always blocked.
  - The family agents themselves can refuse or soften an event in
    character; the filter is a floor, not the only defense.
- **Akshat's own god-mode remains his.** Visitor events are the public
  layer; Akshat's events are the author's layer — separate channel, higher
  priority, never queued behind visitors.
- Blender episodes appear on the site as "latest episode" and are cut from
  the same world state visitors influenced — what the audience did this
  week becomes next episode's story.

### Phase 2 — Twitch / YouTube Live streaming (second)
- The live home streams (the @TheAgenticFamily YouTube channel and stream
  pipeline already exist; Twitch added when Akshat says).
- Chat interacts: chat commands and votes propose god-mode events, which
  pass through the same moderation/queue layer as website events before
  staging; votes pick between queued events, poll outcomes (what should
  Bob cook, where should the family go) shape the day.
- Stream overlays show thoughts, economy, and the event queue; rendered
  Blender episodes premiere on stream and are clipped for Shorts.
- Same guardrails: chat is untrusted input, filtered and rate-limited;
  Akshat's god-mode stays separate and supreme.

### Monetization — watching free, interacting paid
Akshat's decision: sending free-text god-mode events sits behind a
subscription. Design only for now — no payment setup, no sign-ups.

- **Free tier:** watch the family live, thoughts visible, read the event
  queue, vote in polls, watch Blender episodes. The audience grows free.
- **Subscriber tier — $10/month (price set by Akshat, Dec 30, 2026):**
  send free-text god-mode events (through the same moderation/queue
  layer), with a monthly event allowance (design hypothesis: 10
  events/month), a named credit when your event stages ("Event by …"),
  and episode early access.
- **Higher tier (design only, price not set):** larger allowance
  (hypothesis: 40/month), priority queue (events stage sooner), and a
  monthly "director's cut" episode shaped by that tier's events.
- **Founding-member idea:** early subscribers could lock the $10 rate for
  life. To be validated, not launched.
- Safety does not become pay-to-bypass: moderation, rate limits, and
  Mike's zero-tolerance protections apply identically to every tier.
  Paying buys participation, never exemption.
- Akshat's own god-mode is outside this system entirely — author's layer,
  never metered, never queued.

### Later surfaces (only if Akshat wants them)
Discord/Telegram bot for event submission and episode drops, feeding the
same queue and world. Not before Phases 1–2 prove out.

## Honest limits
- Procedural characters are charming stylized figures, not Pixar rigs:
  no lip-sync, no fingers, simple facial features.
- Captions carry the dialogue in v1; real voices are the next layer.
- One set for now; kitchen/bedroom/garden sets are additive later.
- Render time on this VM caps episode length/fps; a GPU or Akshat's Mac
  would raise the ceiling a lot.

## Realism push and render tradeoff (measured Dec 30, 2026)
Akshat wants very realistic visuals, efficiently. Implemented: AgX color,
procedural PBR micro-detail (noise bump + roughness variation on every
material), skin subsurface scattering, hair sheen, warm window area light
with soft shadows, HDRI-style gradient world ambience, camera depth of
field (f/4, focus tracked to the shot target).

Efficient Cycles mode (`RENDER_ENGINE=cycles`): adaptive sampling
(noise threshold 0.05), 128-sample cap, OpenImageDenoise, light-path
clamping (indirect 3.0), limited bounces (6/3/3/2), caustics off,
fast GI, persistent data.

Measured on this VM (no GPU, 4 cores), frame 20 at 1280x720:
- Cycles 128 samples adaptive + OIDN: **244 s/frame** -> a 325-frame
  episode would take ~22 hours. Impractical here tonight.
- Eevee (software GL): ~15 s/frame at 1280x720, ~9 s at 960x540.
Decision: episode 1 renders in Eevee with the full realism material/
lighting stack at 960x540, 10 fps; a Cycles hero still
(`stills/ep01_cycles_hero.png`, 1280x720) shows the path-traced look.
On a GPU machine (or Akshat's Mac), flip `RENDER_ENGINE=cycles` and the
same scene renders path-traced at 1280x720.

Realism ceiling, honestly: fully procedural primitive characters are
stylized figures, not photoreal humans — no skin pores, no strand hair,
no lip-sync, dot eyes. The set/lighting/materials can approach realism;
the characters cap it. Upgrade path when Akshat approves (free only):
CC0 textures/models (Poly Haven, ambientCG), MakeHuman/MPFB for realistic
human meshes, Mixamo for animation, strand hair grooms. Nothing
downloaded yet; no spending.
