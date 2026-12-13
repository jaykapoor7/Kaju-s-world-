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
