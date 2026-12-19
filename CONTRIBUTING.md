# Contributing

Thanks for helping raise Mike.

## Setup

```bash
npm install
npm run dev
npm test
```

No API keys are needed: mock mode is deterministic and fully offline.

## Ground rules

- **No secrets in code or commits.** Keys come from environment variables only
  (see `.env.example`). The YouTube stream key must never appear in the repo.
- **Fictional family only.** No real personal data.
- Keep it **free-tier friendly**: deterministic simulation for economy/needs,
  LLM calls only for thinking/speaking, bounded memory/ledger growth.
- Mike ages in real time (1 simulated day = 1 day of life). Don't change the
  aging rate without discussing it first.
- The agents are simulated, not conscious — keep UI copy honest about that.

## Pull requests

- `npm run typecheck && npm test && npm run build` must pass (CI enforces this).
- Add tests for engine/economy/memory changes.
- Small, focused PRs with a clear description of the behaviour change.
