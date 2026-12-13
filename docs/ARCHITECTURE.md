# Architecture

```
 Supabase pg_cron ──(every minute, Bearer TICK_SECRET)──▶ Vercel /api/tick
                                                            │
                                                            ▼
                         ┌──────────────── lib/engine ────────────────┐
                         │ tick.ts  lease → clock → environment →     │
                         │          creator messages → needs →        │
                         │          action completion → decisions     │
                         │          (mind.ts → LLM → actions.ts) →    │
                         │          reflections → commit → broadcast  │
                         └───────────────┬───────────────▲────────────┘
                                         │ pg-store.ts   │ llm.ts
                                         ▼               │
                              Supabase Postgres     Vercel AI Gateway
                                         │ realtime.send (broadcast)
                                         ▼
                         Browser: lib/client/world-store.ts (zustand)
                                  components/world/* (React Three Fiber)
                                  components/ui/*    (panels, Sanctuary, creator)
```

## Layers

| Concern | Where |
| --- | --- |
| World engine / clock | `lib/engine/tick.ts`, `lib/shared/types.ts` (`simNow`) |
| Agent runtime (observe → recall → decide) | `lib/engine/mind.ts`, `lib/engine/perception.ts` |
| Memory engine | `memories` table; recent + keyword recall + core memories (`Store.recallMemories`) |
| Action validation & execution | `lib/engine/actions.ts` |
| Resource simulation | `lib/engine/environment.ts`, `lib/shared/rules.ts` (`NODES`) |
| Needs | `lib/engine/needs.ts` |
| Society | relationships, agreements, groups (actions + tables) |
| Persistence | `lib/engine/pg-store.ts` (Postgres), `lib/engine/memory-store.ts` (tests) |
| Geography | `lib/shared/terrain.ts`, `lib/shared/landscape.ts`, `lib/shared/pathing.ts` |
| Rendering | `components/world/*` |
| Creator controls | `app/api/creator/[action]`, `components/ui/Creator.tsx` |
| Communication | `messages` table, `message_creator`/`speak` actions, Sanctuary |
| Model providers | `lib/engine/llm.ts` (AI Gateway model ids; swap via `KAJU_MODEL`) |

## Time

The world clock is `sim = anchorSim + (now − anchorReal) × speed` (sim seconds).
Each heartbeat advances everything from the last tick's sim time to now. Agents
choose extended actions (walk somewhere, gather for 15 minutes, build for an
hour); the engine schedules their completion in sim time and the client
interpolates movement along the stored path, so the model is never called per
frame. If the scheduler stops for more than 15 minutes, the clock is rebased on
restart rather than jumping ahead.

## Thinking budget

Each heartbeat runs at most ~10 decisions. Usage is recorded in `llm_usage`. A
speed governor slows the clock when projected spend exceeds
`KAJU_DAILY_BUDGET_USD`; if the budget is still exhausted the world pauses with
`pause_reason = 'budget'` and resumes the next UTC day. Activity is never
invented to fill the gap.

## Concurrency

`worlds.tick_lease_until` is a lease: one tick (or creator intervention) mutates
a world at a time. A tick loads the world, mutates it in memory with dirty
tracking, and commits in a single transaction.

## Security

- World tables have RLS enabled with no anon/authenticated access; the server
  uses a dedicated `kaju_engine` role.
- The browser only reads through the app's API and subscribes to broadcast-only
  Realtime channels.
- Creator powers require `CREATOR_KEY`; heartbeats require `TICK_SECRET`.
- Inhabitants have no access to anything outside the simulation.

## Two worlds

`genesis` is canonical and stays `unborn` until the creator begins Genesis from
the UI. `sandbox` (`/?w=sandbox`) is a disposable test world that can be erased.
