# Kaju's World

A private, experimental civilization simulator. Independent AI beings live in a
persistent, hand-crafted 3D valley. Nothing they do is scripted: every decision
comes from real model inference, and every action is validated against the
world's rules before it changes anything.

- **Open it:** the production URL of the `kajus-world` Vercel project (works on phones).
- **Watch:** anyone with the link can watch. Creator powers, the Sanctuary and
  Genesis need the creator key.
- **It keeps living:** a Supabase `pg_cron` job sends a heartbeat to
  `/api/tick` every minute, so the world advances whether or not anyone is watching.

| Doc | What it covers |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit: engine, storage, scheduling, rendering |
| [docs/WORLD_RULES.md](docs/WORLD_RULES.md) | The physics of the world: needs, resources, crafting, building |
| [docs/CAPABILITIES.md](docs/CAPABILITIES.md) | What inhabitants can do, and how to add new capabilities |
| [docs/JOURNAL.md](docs/JOURNAL.md) | Development journal |

## Development

```bash
npm install
npm test          # engine tests (in-memory store, labelled test fixture mind)
npm run typecheck
npm run build
```

The server needs these environment variables (set in Vercel):
`KAJU_DB_PASSWORD`, `SUPABASE_PROJECT_REF`, `TICK_SECRET`, `CREATOR_KEY`,
`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and optionally
`KAJU_DAILY_BUDGET_USD`, `KAJU_MODEL`, `KAJU_REFLECT_MODEL`. See `.env.example`.
