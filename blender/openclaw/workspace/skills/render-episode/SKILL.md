---
name: render-episode
description: Render a mini-series episode with the Blender pipeline and report stills/specs; never publish without Akshat's approval.
version: 1.0.0
---

# Render Episode

From the `blender/` directory (parent of `openclaw/`):

```bash
./render_episode.sh episodes/ep01.json ep01
```

- Renders frames in 3 parallel chunks, applies captions, generates audio,
  muxes `output/<name>.mp4`, and extracts review stills into `stills/`.
- Renders are slow on CPU/software-GL (tens of seconds per frame at
  professional settings). Start renders in the background; report progress
  with real frame counts, never guessed ETAs.
- After render: verify the MP4 with ffprobe (duration, resolution, fps),
  show Akshat the stills, and stop. Publishing to YouTube/Twitch/website
  requires his explicit approval for that episode.
