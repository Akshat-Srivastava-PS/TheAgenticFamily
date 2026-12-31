# Scheduled episode production (OpenClaw cron)

Jobs run inside the OpenClaw Gateway. Create them after onboarding, e.g.:

```bash
# Weekly: draft next episode from the week's best beats (agent turn)
openclaw cron add --name "weekly-episode-draft" \
  --cron "0 18 * * 0" --tz "America/New_York" --session isolated \
  --message "Review this week's family beats and god-mode events. Select one arc, write episodes/epNN.json, validate it with scripts/director.py, and report the story to Akshat. Do NOT render or publish without his approval."

# On approval only (manual, not scheduled): render
openclaw cron add --name "render-approved-episode" \
  --at "<ISO time Akshat approved>" --session isolated \
  --message "Render the approved episode with ./render_episode.sh, verify with ffprobe, show stills, and stop. Never publish without Akshat's explicit approval."
```

Guardrails: drafting may be scheduled; rendering and publishing always need
Akshat's explicit go-ahead for that episode. Verify exact flags with
`openclaw cron add --help` on the installed version before first use —
config/CLI surfaces change between releases.
