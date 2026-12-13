# Development journal

## 2026-12-13 — From local plan to cloud

- The original brief targeted a MacBook with Ollama and SQLite. It was revised
  to run fully in the cloud: Vercel (Next.js 16, React Three Fiber), Supabase
  (Postgres, Realtime, pg_cron), and Vercel AI Gateway for inference.
- Supabase free tier allows two active projects; with the creator's approval
  `straypaw-staging` was paused and a dedicated `kajus-world` project created.
- Inference: AI Gateway on Vercel authenticates with OIDC (no API key). Default
  decision model `alibaba/qwen3.7-flash`, reflections `alibaba/qwen3.5-flash`, fallback `google/gemini-2.5-flash-lite` (the gateway free tier refuses DeepSeek),
  thinking disabled for cost. A daily budget governs speed.
- Engine: serverless heartbeat with a lease, dirty-tracked commits, and
  validated actions. Tested end-to-end with an in-memory store and a clearly
  labelled scripted test mind (tests only).
- Renderer: procedural terrain with painterly vertex colours and footpath wear,
  a depth-aware river and lake shader, instanced wind-swayed vegetation tied to
  real resource nodes, wildlife at real habitat nodes, procedural inhabitants
  and structures, sky and stars, a day/night cycle, clouds, rain and snow, and
  firelight.
- Visual checks were done with a headless browser on a disposable fixture
  snapshot (scratch only, never deployed).
- Genesis of the canonical world is left for the creator to begin.

## 2026-12-13: walking among them

- The free AI Gateway tier refuses DeepSeek, so the fallback and reflection
  models failed silently at first. Switched to Gemini 2.5 Flash-Lite (fallback)
  and Qwen 3.5 Flash (reflections), both verified live.
- Two test beings independently chose the name "Elara". Names are now unique
  among the living (a world rule, explained to them when it applies).
- Added walking: a third-person camera following a figure of golden light, a
  touch joystick, and an optional visible presence the engine knows about.
  Inhabitants perceive it, hear words said aloud nearby, receive gifts by hand,
  and can answer face to face. Covered by a new engine test.
- Creator powers on each being: bless and carry, recorded as history.
- The Now tab now says plainly what a being is thinking, doing and trying to do,
  and what just happened, in their own words where they gave them.
- Phone layout: solid bottom sheets with an expand handle, wrapped tabs, a
  vertical toolbar that steps aside when a sheet is open, collapsed population
  chips, and a smaller map that starts closed.
